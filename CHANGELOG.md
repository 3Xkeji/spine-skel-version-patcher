# Changelog

作者：3X科技、DeepSeek

## 0.2.1

修复 0.2.0 打开骨骼文件时报错的问题。

### 修复

- **补上 `openCustomDocument`**：VS Code 的只读自定义编辑器契约（`CustomReadonlyEditorProvider`）要求先 `openCustomDocument(uri)` 再 `resolveCustomEditor(document, panel)`，0.2.0 只实现了后者，双击 `.skel` 会抛
  `TypeError: s.provider.openCustomDocument is not a function`，面板打不开。现已实现，并新增 `SkeletonDocument` 承载文档对象。

### 测试

- 端到端测试改为按 VS Code 的真实契约驱动：先 `openCustomDocument`，再 `resolveCustomEditor`，并校验返回的文档带 `uri` 与 `dispose()`。
- 新增「契约校验本身有效」用例：故意传一个缺 `openCustomDocument` 的 provider，确认会被当场抓住，防止测试桩再次变得过于宽松。
- 单测 79 个，全部通过。

## 0.2.0

从零重写，功能与易用性大幅增强。

### 新增

- **只读版本面板**：`.skel` / `.skel.bytes` / `.skel.json` 默认用它打开，显示文件路径、格式、大小、hash、当前/目标版本、备份状态，并提供「立即修复 / 从备份还原 / 在文件夹中显示 / 重新检测」。
- **面板内语言切换按钮**：中文 ⇄ English 一键切换，写回设置并同步所有已打开的面板。
- **工作区扫描命令**：列出全部骨骼文件及版本、状态，支持逐个打开或一键全修。
- **批量修复汇总**：结束提示「扫描 N 个文件，修复 M 个」。
- **自动识别项目运行时版本**：读取 Unity `Packages/manifest.json`、`spine-unity` / `spine-core` / `@esotericsoftware/spine-*` 的 `package.json`，提示采用 3.8.76+ 的版本作为目标，且拒绝建议 4.x。
- **状态栏**：显示上次修复结果，点击可扫描工作区。
- **文本 `.skel.json` 支持**：只替换 `skeleton.spine`（兼容 `skeleton.version`），保留缩进、BOM 与其余字段。
- **写后自检**：替换后重新解析，校验版本、hash 与后续字节，任一不符则不写盘。
- **原子写入**：临时文件 + 改名，避免中断留下半个文件。
- **排除规则**：`spineSkel.exclude` 支持 glob，批量操作跳过 `node_modules` 等目录。
- **无依赖 VSIX 打包脚本**：`tools/make-vsix.js`，不需要 `vsce`、不需要联网。

### 变更

- 备份后缀统一为 `.bak`，已存在时不覆盖。
- 配置项补齐：`targetVersion`、`sourceVersions`、`autoFixOnOpen`、`createBackup`、`exclude`、`language`、`autoDetectProjectVersion`、`notifyOnFix`。
- 命令标题、设置描述通过 `package.nls.json` / `package.nls.zh-cn.json` 本地化，跟随 VS Code 显示语言。

### 测试

- 77 个用例：逻辑单测 60 + 端到端 17（vscode API 桩，真实磁盘读写）。

## 0.1.0

- 加入中英文切换（auto / zh-cn / en）。
- 作者署名为 3X科技、DeepSeek。

## 0.0.1

- 首个版本：把 3.8.75 的版本标签改为 3.8.96，打开即修、自动备份。
