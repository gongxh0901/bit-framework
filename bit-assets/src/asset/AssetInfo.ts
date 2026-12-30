/**
 * @Author: Gongxh
 * @Date: 2025-10-21
 * @Description: 一条去重后的加载配置及其在本次任务内的状态
 */

import { Asset, AssetManager } from "cc";
import { IAssetConfig, StateType } from "./header";

export class AssetInfo implements IAssetConfig {
    /** @internal */
    private readonly _type: typeof Asset;
    /** @internal */
    private readonly _path: string;
    /** @internal */
    private readonly _isFile: boolean;
    /** @internal */
    private readonly _bundle: string;
    /** @internal */
    private _status: StateType = StateType.Wait;

    /** 所属包及其依赖就绪后赋值。 @internal */
    public _assetBundle: AssetManager.Bundle;
    /** 单文件曾命中的 UUID，失败后只保留标识供手动重试核对。 @internal */
    public cachedUUID?: string;
    /** 已计入总进度的比例，目录重试时保留。 @internal */
    public progress: number = 0;
    /** 加载失败的单文件在重试时独立请求。 @internal */
    public loadSeparately: boolean = false;

    /** @internal */
    constructor(info: IAssetConfig) {
        this._type = info.type || Asset;
        this._path = info.path;
        this._isFile = info.isFile || false;
        this._bundle = info.bundle || "resources";
    }

    public get type(): typeof Asset { return this._type; }
    public get path(): string { return this._path; }
    public get isFile(): boolean { return this._isFile; }
    public get bundle(): string { return this._bundle; }
    public get assetBundle(): AssetManager.Bundle { return this._assetBundle; }

    public get status(): StateType { return this._status; }
    public set status(status: StateType) { this._status = status; }
}
