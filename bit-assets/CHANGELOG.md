# @gongxh/bit-assets

## 0.6.2

### Patch Changes

- 1e5565a: AssetLoader 在每次 start 调用内对重复配置去重，合并同类型文件请求，复用目录扫描结果，并提供可选的 timing 回调。AssetPool 按 UUID 管理引用，支持按类型查询和释放同路径资源，避免误取或误释放。

## 0.6.1

### Patch Changes

- a99c7b8: fix:fgui 列表中组件触摸后关闭所在窗口事件继续派发导致的崩溃

## 0.6.0

### Minor Changes

- 52af108: 简化发布流程

## 0.5.7

### Patch Changes

- 9604b69: 更新发布流程

## 0.5.6

### Patch Changes

- e654a72: 仅保留 GitHub 维护和 GitHub Actions 到 npmjs 的发布流程；全部包按发布计划统一升级至 0.5.6，FairyGUI 相关包同步使用包含 GLoader 原始图片尺寸修复的 0.5.6 版本。
