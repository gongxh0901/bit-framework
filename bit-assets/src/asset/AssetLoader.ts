/**
 * @Author: Gongxh
 * @Date: 2025-02-11
 * @Description: 资源加载器
 */

import { AssetLoaderAgent } from "./AssetLoaderAgent";
import { IAssetConfig } from "./header";
import { LoadBatch } from "./LoadBatch";

export class AssetLoader extends AssetLoaderAgent {
    /** @internal */
    protected _name: string;

    constructor(batchName?: string) {
        super();
        this._name = batchName || "";
    }

    /**
     * 每次调用独立调度，批次名仅用于资源池的批量释放。
     * 同一包内路径、类型和文件标记相同的配置只加载一次。
     */
    public start(assetConfigs: IAssetConfig[]): void {
        this._batch = new LoadBatch(this._name, this._maxParallel, this._maxRetry, batch => {
            // 保留子类的失败分析入口。较早的任务结束时只能通知它自己的回调。
            if (batch === this._batch) {
                this.downloadFaildAnalysis();
            } else {
                batch.reportFailure();
            }
        });
        this._batch.start(assetConfigs, this._callbacks);
    }

    /** 只重试最近一次 start 最终失败的部分。加载中或已成功时忽略。 */
    public retryDownLoadFailedAssets(): void {
        this._batch?.retryFailed(this._callbacks);
    }
}
