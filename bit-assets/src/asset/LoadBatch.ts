import { Asset, assetManager, AssetManager, resources } from "cc";
import { AssetInfo } from "./AssetInfo";
import { AssetPool } from "./AssetPool";
import { AssetUtils } from "./AssetUtils";
import { DirectoryCache } from "./DirectoryCache";
import { ErrorCode, IAssetConfig, StateType } from "./header";

/** 单次 start 或手动重试的统计，包含本轮自动重试。 */
interface ILoadTiming {
    /** 本轮需要加载的配置数，已去重。 */
    itemCount: number;
    /** 向 AssetUtils 请求包的次数，包含依赖包。 */
    bundleCount: number;
    /** 发给引擎的文件组、单文件和目录请求总数。 */
    requestCount: number;
    /** 自动重试的轮数。 */
    retryCount: number;
    /** 到首次发起资源请求的耗时，单位毫秒。未发起时为 null。 */
    firstRequestMs: number | null;
    /** 到成功入池或最终失败的耗时，单位毫秒。 */
    totalMs: number;
}

export interface ILoadCallbacks {
    complete: () => void;
    fail?: (code: number, msg: string) => void;
    /** 每条去重配置权重相同，只有全部入池后才报告 1。 */
    progress?: (percent: number) => void;
    /** 可选，在 complete 或 fail 前报告一次耗时。 */
    timing?: (stats: ILoadTiming) => void;
}

/** 同包同类型文件共用一次引擎请求，限制单次解析和入池的数量。 */
const FileGroupSize = 8;

/** 一次 start 独占队列、包请求和进度，手动重试时保留已完成的部分。 */
export class LoadBatch {
    public readonly items: AssetInfo[] = [];
    private _callbacks: ILoadCallbacks;
    private readonly _bundles = new Map<string, Promise<AssetManager.Bundle | null>>();
    private readonly _bundleErrors = new Map<string, string>();
    private readonly _directories = new Map<string, DirectoryCache>();
    /** 加载期间保护缓存命中项，不改变资源池持有的引用和首次入池归属。 */
    private readonly _heldFiles = new Map<AssetInfo, Asset>();
    private _pendingBundles = 0;

    private readonly _queue: AssetInfo[][] = [];
    private _cursor = 0;
    private _active = 0;
    private _failed: AssetInfo[] = [];
    private _fileErrors: string[] = [];
    private _retryCount = 0;
    private _running = false;

    /** 已完成配置数加上各目录已报告的部分进度。 */
    private _completed = 0;
    private _progressFrame: number | null = null;
    private _timing: ILoadTiming | null = null;
    private _startTime = 0;

    constructor(private readonly _name: string, private readonly _parallel: number, private readonly _retry: number, private readonly _onFileFailure: (batch: LoadBatch) => void) {}

    public start(configs: IAssetConfig[], callbacks: ILoadCallbacks): void {
        this.begin(callbacks);
        // 用构造函数本身区分类型，避免同名类或压缩后的类名冲突。
        const seen = new Map<typeof Asset, Set<string>>();
        for (const config of configs) {
            const item = new AssetInfo(config);
            let keys = seen.get(item.type);
            if (!keys) {
                keys = new Set<string>();
                seen.set(item.type, keys);
            }
            const key = JSON.stringify([item.bundle, item.path, item.isFile]);
            if (!keys.has(key)) {
                keys.add(key);
                this.items.push(item);
            }
        }
        this.run(this.items);
    }

    public retryFailed(callbacks: ILoadCallbacks): void {
        if (this._running || !this._failed.length) {
            return;
        }
        this.begin(callbacks);
        const retry = this._failed.slice();
        for (const item of this.items) {
            if (item.status !== StateType.Finish || !item.cachedUUID) {
                continue;
            }
            const asset = this.pooledFile(item.cachedUUID);
            if (asset) {
                this.holdFile(item, asset);
            } else {
                // 失败回调可能已释放整个批次。保留已报告的进度，重新取得缺失项。
                retry.push(item);
            }
        }
        this.run(retry);
    }

    private begin(callbacks: ILoadCallbacks): void {
        // 逐项保存，兼容用类的原型方法提供回调。
        this._callbacks = { complete: callbacks?.complete, fail: callbacks?.fail, progress: callbacks?.progress, timing: callbacks?.timing };
        this._running = true;
        this._retryCount = 0;
        this._timing = null;
        if (callbacks?.timing) {
            this._startTime = Date.now();
            this._timing = { itemCount: 0, bundleCount: 0, requestCount: 0, retryCount: 0, firstRequestMs: null, totalMs: 0 };
        }
    }

    /** 上一轮的包和资源请求全部结束后，才会进入下一轮。 */
    private run(items: AssetInfo[]): void {
        if (this._timing && this._retryCount === 0) {
            this._timing.itemCount = items.length;
        }
        for (const name of this._bundleErrors.keys()) {
            this._bundles.delete(name);
        }
        this._bundleErrors.clear();
        this._failed = [];
        this._fileErrors = [];
        this._queue.length = 0;
        this._cursor = 0;

        const groups = new Map<string, AssetInfo[]>();
        for (const item of items) {
            item.status = StateType.Wait;
            let group = groups.get(item.bundle);
            if (!group) {
                group = [];
                groups.set(item.bundle, group);
            }
            group.push(item);
        }
        this._pendingBundles = groups.size;
        if (!groups.size) {
            this.finish();
            return;
        }
        for (const [name, group] of groups) {
            this.prepareBundle(name, group);
        }
    }

    private async prepareBundle(name: string, items: AssetInfo[]): Promise<void> {
        const bundle = name === "resources" && !resources.deps?.length ? resources : await this.loadBundle(name, new Set());
        if (bundle) {
            if (this.enqueue(bundle, items)) {
                // 即使全部命中缓存，非空批次也在 start 返回后通知。
                await Promise.resolve();
                this.updateProgress();
            }
        } else {
            for (const item of items) {
                item.status = StateType.Error;
                this._failed.push(item);
            }
        }
        this._pendingBundles--;
        this.pump();
    }

    /** 只缓存包本身的请求，各入口分别检查依赖，避免互相等待。 */
    private async loadBundle(name: string, visited: Set<string>): Promise<AssetManager.Bundle | null> {
        visited.add(name);
        let request = this._bundles.get(name);
        if (!request) {
            if (name === "resources") {
                request = Promise.resolve(resources);
            } else {
                if (this._timing) {
                    this._timing.bundleCount++;
                }
                request = AssetUtils.loadBundle(name).catch((error: Error): null => {
                    this._bundleErrors.set(name, error.message);
                    return null;
                });
            }
            this._bundles.set(name, request);
        }
        const bundle = await request;
        if (!bundle?.deps?.length) {
            return bundle;
        }
        // 同一入口的各分支共用 visited，首次访问的分支负责等待，环不会相互阻塞。
        const dependencies: Promise<AssetManager.Bundle | null>[] = [];
        for (const dep of bundle.deps) {
            if (!visited.has(dep)) {
                dependencies.push(this.loadBundle(dep, visited));
            }
        }
        const results = await Promise.all(dependencies);
        return results.every(Boolean) ? bundle : null;
    }

    /** 返回本次是否有文件直接命中缓存。未命中的文件仍按原规则分组。 */
    private enqueue(bundle: AssetManager.Bundle, items: AssetInfo[]): boolean {
        let cached = false;
        const files = new Map<typeof Asset, AssetInfo[]>();
        const directories: AssetInfo[] = [];
        for (const item of items) {
            item._assetBundle = bundle;
            if (!item.isFile) {
                directories.push(item);
                this._queue.push([item]);
                continue;
            }
            if (this.useCachedFile(item)) {
                this.completeItem(item);
                cached = true;
                continue;
            }
            if (item.loadSeparately) {
                this._queue.push([item]);
                continue;
            }
            let group = files.get(item.type);
            if (!group || group.length === FileGroupSize) {
                group = [];
                files.set(item.type, group);
                this._queue.push(group);
            }
            group.push(item);
        }
        if (directories.length) {
            this._directories.set(items[0].bundle, new DirectoryCache(directories));
        }
        return cached;
    }

    private pooledFile(uuid: string): Asset | undefined {
        if (!AssetPool.hasUUID(uuid)) {
            return undefined;
        }
        const asset = AssetPool.getByUUID(uuid);
        if (asset.isValid) {
            return asset;
        }
        // 引擎强制释放可绕过引用计数。清掉已失效的记录，允许同 UUID 重新入池。
        AssetPool.releaseUUID(uuid);
        return undefined;
    }

    private holdFile(item: AssetInfo, asset: Asset): void {
        asset.addRef();
        this._heldFiles.set(item, asset);
        item.cachedUUID = asset.uuid;
    }

    private useCachedFile(item: AssetInfo): boolean {
        try {
            // 让引擎按路径和构造函数选择资源，避免同路径的其他类型误命中。
            const asset = item.assetBundle.get?.(item.path, item.type);
            if (!asset?.isValid || !asset.uuid) {
                return false;
            }
            const pooled = this.pooledFile(asset.uuid);
            if (pooled && pooled !== asset) {
                return false;
            }
            if (!pooled) {
                AssetPool.add(asset, item.assetBundle, this._name);
            }
            this.holdFile(item, asset);
            return true;
        } catch {
            // 缓存查询或入池异常时，交由正常加载流程处理错误和重试。
            return false;
        }
    }

    /** 原归属批次仍在时沿用其记录，已释放时才以当前批次重新入池。 */
    private restoreCachedFiles(): void {
        for (const [item, asset] of this._heldFiles) {
            try {
                const pooled = this.pooledFile(item.cachedUUID);
                if (!asset.isValid) {
                    throw new Error("加载期间缓存资源已失效");
                }
                if (!pooled) {
                    AssetPool.add(asset, item.assetBundle, this._name);
                } else if (pooled !== asset) {
                    throw new Error("加载期间同一 UUID 的资源已更换");
                }
            } catch (error) {
                this._heldFiles.delete(item);
                asset.decRef();
                this.failGroup([item], error);
            }
        }
    }

    private completeItem(item: AssetInfo): void {
        item.status = StateType.Finish;
        this._completed += 1 - item.progress;
        item.progress = 1;
    }

    /** 就绪的包立即参与调度，所有包共用并发上限。 */
    private pump(): void {
        while (this._active < this._parallel && this._cursor < this._queue.length) {
            const group = this._queue[this._cursor++];
            this._active++;
            this.loadGroup(group);
        }
        if (this._pendingBundles || this._active) {
            return;
        }
        this._directories.clear();
        if (!this._failed.length) {
            this.restoreCachedFiles();
        }
        if (this._failed.length && this._retryCount < this._retry) {
            this._retryCount++;
            this.run(this._failed);
            return;
        }
        this.finish();
    }

    private async loadGroup(group: AssetInfo[]): Promise<void> {
        for (const item of group) {
            item.status = StateType.Loading;
        }
        if (this._timing) {
            if (!this._timing.requestCount) {
                this._timing.firstRequestMs = Date.now() - this._startTime;
            }
            this._timing.requestCount++;
        }

        try {
            const result = await this.request(group);
            AssetPool.add(result, group[0].assetBundle, this._name);
            // 手动重试时，原缓存项可能已被回收，本轮重新加载的实例也要保护到完成。
            for (let i = 0; i < group.length; i++) {
                if (group[i].cachedUUID) {
                    this.holdFile(group[i], Array.isArray(result) ? result[i] : result);
                }
            }
        } catch (error) {
            this.failGroup(group, error);
            this._active--;
            this.pump();
            return;
        }

        for (const item of group) {
            this.completeItem(item);
        }
        this._active--;
        this.updateProgress();
        this.pump();
    }

    private failGroup(group: AssetInfo[], error: unknown): void {
        // 引擎的数组加载失败时没有逐文件结果，下一轮拆单定位，已成功的组不再请求。
        for (const item of group) {
            item.status = StateType.Error;
            item.loadSeparately = item.isFile;
            this._failed.push(item);
        }
        const paths = group.map(item => item.path).join(", ");
        this._fileErrors.push(`bundle:${group[0].bundle} path:${paths} ${(error as Error).message}`);
    }

    private request(group: AssetInfo[]): Promise<Asset | Asset[]> {
        const item = group[0];
        return new Promise((resolve, reject) => {
            let settled = false;
            const complete = (error: Error | null, result: Asset | Asset[]): void => {
                settled = true;
                if (error) {
                    reject(error);
                } else {
                    resolve(result);
                }
            };
            if (group.length > 1) {
                item.assetBundle.load(group.map(file => file.path), item.type, complete);
            } else if (item.isFile) {
                item.assetBundle.load(item.path, item.type, complete);
            } else {
                const onProgress = (value: number, total: number): void => {
                    // 依赖展开可能增大 total。只累计前进的部分，最后一步等目录成功入池。
                    if (settled || !this._callbacks.progress || value <= 0 || value >= total) {
                        return;
                    }
                    const progress = value / total;
                    if (progress > item.progress) {
                        this._completed += progress - item.progress;
                        item.progress = progress;
                        this.updateProgress();
                    }
                };
                let uuids: string[] | undefined;
                if (assetManager.loadAny) {
                    // 目录排队期间可能已卸载并重新打开同名包。
                    const current = assetManager.getBundle(item.assetBundle.name);
                    if (!current) {
                        throw new Error(`资源包已卸载: ${item.bundle}`);
                    }
                    item._assetBundle = current;
                    uuids = this._directories.get(item.bundle).get(item);
                }
                if (uuids) {
                    assetManager.loadAny(uuids, { bundle: item.assetBundle.name }, onProgress, complete);
                } else {
                    item.assetBundle.loadDir(item.path, item.type, onProgress, complete);
                }
            }
        });
    }

    private updateProgress(): void {
        if (!this._callbacks.progress || this._completed >= this.items.length || this._progressFrame !== null) {
            return;
        }
        if (typeof requestAnimationFrame !== "function") {
            this._callbacks.progress(this._completed / this.items.length);
            return;
        }
        // 一帧内只投递一次最新进度，末次 1 由 finish 在入池完成后单独发送。
        const frame = requestAnimationFrame(() => {
            if (this._progressFrame === frame) {
                this._progressFrame = null;
                if (this._completed < this.items.length) {
                    this._callbacks.progress(this._completed / this.items.length);
                }
            }
        });
        this._progressFrame = frame;
    }

    private finish(): void {
        // 先清理临时引用，允许 fail 回调立即发起下一次手动重试。
        for (const [item, asset] of this._heldFiles) {
            asset.decRef(this.pooledFile(item.cachedUUID) !== asset);
        }
        this._heldFiles.clear();
        if (this._progressFrame !== null) {
            if (typeof cancelAnimationFrame === "function") {
                cancelAnimationFrame(this._progressFrame);
            }
            this._progressFrame = null;
        }
        if (this._timing) {
            this._timing.retryCount = this._retryCount;
            this._timing.totalMs = Date.now() - this._startTime;
            this._callbacks.timing(this._timing);
        }
        this._running = false;
        if (this._bundleErrors.size) {
            this.reportFailure();
        } else if (this._failed.length) {
            this._onFileFailure(this);
        } else {
            this._callbacks.progress?.(1);
            this._callbacks.complete?.();
        }
    }

    public reportFailure(): void {
        const errors: string[] = [];
        for (const [name, message] of this._bundleErrors) {
            errors.push(`加载bundle【${name}】失败: ${message}`);
        }
        if (this._fileErrors.length) {
            errors.push(`加载失败资源:\n${this._fileErrors.join("\n")}`);
        }
        const code = this._bundleErrors.size ? ErrorCode.BundleLoadFailed : ErrorCode.FileLoadFailed;
        this._callbacks.fail?.(code, errors.join("\n"));
    }
}
