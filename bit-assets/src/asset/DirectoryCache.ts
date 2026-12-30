import { type Asset, assetManager, type AssetManager } from "cc";
import type { AssetInfo } from "./AssetInfo";

function parent(path: string): string {
    const separator = path.lastIndexOf("/");
    return separator < 0 ? "" : path.slice(0, separator);
}

/** 只供同一轮加载的同包目录使用。取得并发位时才展开，下一轮重新查询。 */
export class DirectoryCache {
    private readonly _lists = new Map<AssetInfo, string[]>();
    private _bundle: AssetManager.Bundle;
    private _sample: ReturnType<AssetManager.Bundle["getAssetInfo"]>;

    constructor(private readonly _items: AssetInfo[]) {}

    public get(item: AssetInfo): string[] | undefined {
        const bundle = item.assetBundle;
        try {
            if (this._items.length === 1) {
                return bundle.getDirWithPath(item.path, item.type).map(info => info.uuid);
            }
            // Creator 重新初始化配置时会重建资源记录，即使复用同一包实例和依赖数组。
            if (bundle !== this._bundle || !this._sample || bundle.getAssetInfo(this._sample.uuid) !== this._sample) {
                this.scan(bundle);
            }
            return this._lists.get(item);
        } catch {
            // 无法读取元数据时交还 loadDir，让引擎回报错误。
            this._lists.clear();
            this._sample = undefined;
            return undefined;
        }
    }

    private scan(bundle: AssetManager.Bundle): void {
        this._bundle = bundle;
        this._lists.clear();
        const pending = new Map<string, Map<typeof Asset, string[]>>();
        let root: string;
        for (const item of this._items) {
            const path = assetManager.utils.normalize(item.path);
            const dir = path.endsWith("/") ? path.slice(0, -1) : path;
            let types = pending.get(dir);
            if (!types) {
                types = new Map();
                pending.set(dir, types);
            }
            if (!types.has(item.type)) {
                types.set(item.type, []);
            }
            this._lists.set(item, types.get(item.type));

            if (root === undefined) {
                root = dir;
            }
            while (root && dir !== root && !dir.startsWith(root + "/")) {
                root = parent(root);
            }
        }

        // 用一条真实的包内记录核对后续请求。空目录也必须能识别排队期间的换包。
        const infos = bundle.getDirWithPath("");
        this._sample = infos[0];
        for (const info of infos) {
            let path = info.path;
            if (root && path !== root && !path.startsWith(root + "/")) {
                continue;
            }
            while (true) {
                const types = pending.get(path);
                if (types) {
                    for (const [type, uuids] of types) {
                        if (info.ctor === type || info.ctor?.prototype instanceof type) {
                            uuids.push(info.uuid);
                        }
                    }
                }
                if (path === root || !path) {
                    break;
                }
                path = parent(path);
            }
        }
    }
}
