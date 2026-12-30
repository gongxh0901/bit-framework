# bit-assets

基于 Cocos Creator 的资源加载管理库，提供简单易用的资源加载和批量管理功能。

## 简介

`bit-assets` 是一个专为 Cocos Creator 设计的资源管理库，支持通过路径或 UUID 加载资源，提供批量加载、并行控制、失败重试等功能。资源加载采用手动管理模式，支持按批次卸载资源，适合需要精细控制资源生命周期的场景（如战斗场景切换）。

**核心特性**：
- 📦 支持路径和 UUID 两种方式获取资源
- 🔄 同一次 `AssetLoader.start()` 调用内的重复配置只入队一次
- 🎯 按批次管理资源，支持批量卸载
- ⚡ 支持并行加载控制和失败重试
- 📊 提供加载进度、完成、失败回调

## 安装

```bash
npm install @gongxh/bit-assets
```

## 使用说明

### 资源加载器 (AssetLoader)

用于加载资源，支持配置加载参数和回调：

- `start(configs)` - 开始加载资源列表
- `retryDownLoadFailedAssets()` - 重试加载失败的资源
- `parallel` - 设置最大并行加载数量（默认：10）
- `retry` - 设置失败重试次数（默认：0）
- `setCallbacks()` - 设置加载进度、完成、失败回调

**资源配置 (IAssetConfig)**：
- `path` - 资源路径（必填）
- `type` - 资源类型（可选，默认 `cc.Asset`）
- `isFile` - 是否为单个文件（可选，默认 `false`）
- `bundle` - 资源 bundle 名称（可选，默认 `"resources"`）

同一批次按 `bundle`、`path`、`type` 和 `isFile` 去重。省略可选项等同于显式填写默认值。重复配置保留第一项，只计一次进度。不同类型、单文件与目录分别加载和计数。每次调用 `start()` 都独立去重，即使批次名相同也不会跨调用合并。

### 资源池 (AssetPool)

资源池按 UUID 持有资源，同一个 UUID 只增加一次引用，归属首次入池时指定的批次。

**资源获取**：
- `has(path, bundlename?, type?)` - 检查路径下是否存在匹配的资源
- `get<T>(path, bundlename?, type?)` - 获取路径下唯一匹配的资源
- `hasUUID(uuid)` - 按 UUID 检查资源
- `getByUUID<T>(uuid)` - 按 UUID 获取资源

**资源释放**：
- `releasePath(path, bundlename?, type?)` - 释放路径下唯一匹配的资源
- `releaseDir(dir, bundlename?, asset?)` - 按文件夹释放资源
- `releaseUUID(uuid)` - 按 UUID 释放资源
- `releaseBatchAssets(batchName)` - 按批次释放资源
- `releaseAll()` - 释放所有加载的资源

路径唯一时可以沿用原调用。若同一路径同时加载了材质和着色器，使用 `AssetPool.get("material/battle-shade", "battle_base", Material)` 指定运行时类型。泛型 `<T>` 只参与类型检查。仍有多个匹配项时，`get` 告警并返回 `undefined`，`releasePath` 告警并保留资源，此时可按 UUID 操作。

### 典型使用场景

**场景切换时批量加载和卸载**：
1. 进入战斗场景时，使用 `new AssetLoader("battle")` 加载所有战斗资源
2. 退出战斗场景时，调用 `AssetPool.releaseBatchAssets("battle")` 一键释放所有资源

详细 API 请查看 `bit-assets.d.ts` 类型定义文件。

## 许可证

MIT License

## 作者

**bit老宫** (gongxh)  
**邮箱**: gong.xinhai@163.com

## 源码仓库

- [GitHub](https://github.com/Gongxh0901/bit-framework)
- [npm](https://www.npmjs.com/package/@gongxh/bit-assets)
