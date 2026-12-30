/**
 * @Author: Gongxh
 * @Date: 2025-10-21
 * @Description: 加载器的公共设置和回调
 */

import { AssetInfo } from "./AssetInfo";
import { ILoadCallbacks, LoadBatch } from "./LoadBatch";

export class AssetLoaderAgent {
    /** @internal */
    protected _maxParallel: number = 10;
    /** @internal */
    protected _maxRetry: number = 0;
    /** @internal */
    protected _callbacks: ILoadCallbacks;
    /** 最近一次 start 的任务，供手动重试使用。 @internal */
    protected _batch: LoadBatch;

    /** 同时执行的资源请求上限，单个目录或同类型的一组文件占一个并发位，默认 10。 */
    public set parallel(parallel: number) {
        this._maxParallel = Math.max(1, parallel);
    }

    /** 失败后自动重试的次数，默认 0。 */
    public set retry(retry: number) {
        this._maxRetry = retry;
    }

    /** 通过索引获取最近一次加载的资源配置。 */
    protected getAssetInfo(index: number): AssetInfo {
        return this._batch?.items[index];
    }

    protected downloadFaildAnalysis(): void {
        this._batch?.reportFailure();
    }

    /** 设置后续加载的回调。每次 start 独立保存回调，timing 可选。 */
    public setCallbacks(res: ILoadCallbacks): void {
        this._callbacks = res;
    }
}
