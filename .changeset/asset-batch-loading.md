---
"@gongxh/bit-assets": patch
---

AssetLoader 在每次 start 调用内对重复配置去重，合并同类型文件请求，复用目录扫描结果，并提供可选的 timing 回调。AssetPool 按 UUID 管理引用，支持按类型查询和释放同路径资源，避免误取或误释放。
