/**
 * @Author: Gongxh
 * @Date: 2025-02-11
 * @Description: 资源池
 */

import { Asset, assetManager, AssetManager, type Constructor, resources } from "cc";
import { AssetUtils } from "./AssetUtils";

/** 一个 UUID 只持有一次引用，批次归属由首次入池决定。 */
interface IAssetRecord {
    readonly uuid: string;
    readonly asset: Asset;
    readonly bundleName: string;
    /** 只有可按路径寻址的资源才有此字段。 */
    readonly path: string | undefined;
    readonly batchName: string;
}

export class AssetPool {
    /** UUID 对应唯一的资源记录。 @internal */
    private static readonly _assets = new Map<string, IAssetRecord>();

    /** 包名 → 路径 → 同路径的资源。材质和着色器等资源可以同名。 @internal */
    private static readonly _paths = new Map<string, Map<string, IAssetRecord[]>>();

    /** 批次名 → 首次在该批次入池的 UUID。 @internal */
    private static readonly _batchUUIDs = new Map<string, Set<string>>();

    /** 添加单个或一组资源。重复添加同一 UUID 不增加引用，也不改变其所属批次。 */
    public static add(asset: Asset[] | Asset, bundle: AssetManager.Bundle = resources, batchName: string = ""): void {
        if (Array.isArray(asset)) {
            for (const item of asset) {
                this.add(item, bundle, batchName);
            }
            return;
        }

        const uuid = asset.uuid;
        if (!uuid) {
            throw new Error(`[AssetPool] 资源缺少 UUID，无法加入资源池，bundle=${bundle.name}`);
        }
        if (this._assets.has(uuid)) {
            return;
        }

        const info = bundle.getAssetInfo(uuid);
        if (!info) {
            throw new Error(`[AssetPool] 资源不在指定包中，bundle=${bundle.name}，uuid=${uuid}`);
        }
        const path = "path" in info && typeof info.path === "string" ? info.path : undefined;
        const record: IAssetRecord = { uuid, asset, bundleName: bundle.name, path, batchName };
        asset.addRef();
        this._assets.set(uuid, record);

        if (path !== undefined) {
            let paths = this._paths.get(bundle.name);
            if (!paths) {
                paths = new Map();
                this._paths.set(bundle.name, paths);
            }
            let records = paths.get(path);
            if (!records) {
                records = [];
                paths.set(path, records);
            }
            records.push(record);
        }

        if (batchName) {
            let uuids = this._batchUUIDs.get(batchName);
            if (!uuids) {
                uuids = new Set();
                this._batchUUIDs.set(batchName, uuids);
            }
            uuids.add(uuid);
        }
    }

    /** 沿用 bundle:path 格式，同一路径只列一次。 */
    public static getAllAssetPaths(): string[] {
        const paths = new Set<string>();
        for (const record of this._assets.values()) {
            if (record.path !== undefined) {
                paths.add(`${record.bundleName}:${record.path}`);
            }
        }
        return Array.from(paths);
    }

    /** 检查路径下是否存在资源，传入类型时只检查该类型及其子类。 */
    public static has(path: string, bundlename: string = "resources", type?: Constructor<Asset>): boolean {
        const records = this._paths.get(bundlename)?.get(path);
        if (!records) {
            return false;
        }
        return !type || records.some(record => record.asset instanceof type);
    }

    /**
     * 取得唯一匹配的资源。泛型只用于类型检查，同路径有多个资源时需传入第三个参数或使用 getByUUID。
     * 未加载或无法唯一匹配时告警并返回 undefined。
     */
    public static get<T extends Asset>(path: string, bundlename: string = "resources", type?: Constructor<T>): T {
        return this.findByPath(path, bundlename, type)?.asset as T;
    }

    /** 按 UUID 判断资源是否存在。 */
    public static hasUUID(uuid: string): boolean {
        return this._assets.has(uuid);
    }

    /** 按 UUID 获取资源。 */
    public static getByUUID<T extends Asset>(uuid: string): T {
        const record = this._assets.get(uuid);
        if (!record) {
            console.warn(`获取资源失败: 资源 uuid:${uuid} 未加载`);
        }
        return record?.asset as T;
    }

    /** 释放首次由指定批次加入的资源。 */
    public static releaseBatchAssets(batchName: string): void {
        const uuids = this._batchUUIDs.get(batchName);
        if (!uuids) {
            return;
        }
        for (const uuid of uuids) {
            this.releaseUUID(uuid);
        }
    }

    /** 按路径释放唯一匹配的资源。存在多个匹配项时保留所有资源，需指定类型或改用 releaseUUID。 */
    public static releasePath(path: string, bundlename: string = "resources", type?: Constructor<Asset>): void {
        const record = this.findByPath(path, bundlename, type);
        if (record) {
            this.releaseUUID(record.uuid);
        }
    }

    /** 按包名、目录和资源类型释放资源，不传类型时释放目录下的所有类型。 */
    public static async releaseDir(dir: string, bundlename: string = "resources", asset?: typeof Asset): Promise<void> {
        const bundle = bundlename === "resources" ? resources : await AssetUtils.loadBundle(bundlename);
        const uuids = AssetUtils.getUUIDs(dir, asset, bundle);
        for (const uuid of uuids) {
            this.releaseUUID(uuid);
        }
    }

    /** 所有释放入口统一按 UUID 清理索引，再归还资源池持有的引用。 */
    public static releaseUUID(uuid: string): void {
        const record = this._assets.get(uuid);
        if (!record) {
            return;
        }
        this._assets.delete(uuid);
        const { bundleName, path, batchName, asset } = record;
        if (path !== undefined) {
            const paths = this._paths.get(bundleName);
            const records = paths.get(path);
            records.splice(records.indexOf(record), 1);
            if (!records.length) {
                paths.delete(path);
            }
            if (!paths.size) {
                this._paths.delete(bundleName);
            }
        }
        if (batchName) {
            const uuids = this._batchUUIDs.get(batchName);
            uuids.delete(uuid);
            if (!uuids.size) {
                this._batchUUIDs.delete(batchName);
            }
        }
        asset.decRef();
    }

    /** 释放全部入池资源。 */
    public static releaseAll(): void {
        for (const uuid of this._assets.keys()) {
            this.releaseUUID(uuid);
        }
    }

    public static getBundle(bundlename: string = "resources"): AssetManager.Bundle {
        const bundle = assetManager.getBundle(bundlename);
        if (!bundle) {
            throw new Error(`获取bundle失败: bundle名 ${bundlename} 未加载`);
        }
        return bundle;
    }

    private static findByPath(path: string, bundleName: string, type?: Constructor<Asset>): IAssetRecord | undefined {
        const records = this._paths.get(bundleName)?.get(path);
        let match: IAssetRecord | undefined;
        for (const record of records || []) {
            if (type && !(record.asset instanceof type)) {
                continue;
            }
            if (match) {
                console.warn(`[AssetPool] 同一路径匹配到多个资源，请指定类型或使用 UUID，bundle=${bundleName}，path=${path}`);
                return undefined;
            }
            match = record;
        }
        if (!match) {
            console.warn(`[AssetPool] 未加载匹配的资源，bundle=${bundleName}，path=${path}`);
        }
        return match;
    }
}
