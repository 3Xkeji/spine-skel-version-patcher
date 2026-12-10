# Spine 骨骼版本修复（spine-skel-version-patcher）

作者：**3X科技**、**DeepSeek**

一个 VS Code 插件：把 **Spine 3.8.75** 导出的骨骼文件里的版本标签，原地改成运行时可接受的版本（默认 `3.8.96`）。
打开即修、自动备份、一键还原，支持二进制 `.skel`、Unity 常见的 `.skel.bytes`，以及文本 `.skel.json`。

---

## 为什么需要它

Spine 3.8 的官方运行时对版本标签有硬编码拦截（`SkeletonBinary.java` / `SkeletonJson.java`）：

```java
skeletonData.version = input.readString();   // 二进制文件里第 2 个字符串就是版本号
if ("3.8.75".equals(skeletonData.version))
    throw new RuntimeException("Unsupported skeleton data, please export with a newer version of Spine.");
```

所以 3.8.75 导出的资源在 3.8 运行时里会直接加载失败。把这段版本字符串改成 `3.8.96`（长度相同，其余字节一个不动）就能通过检查并正常加载。

> ⚠️ **这不是长久之计**：官方屏蔽 3.8.75 是因为该版本导出器在 skins / 换装数据上有已知问题，官方建议用较新的 3.8（如 3.8.99）重新导出。改标签适合「只有旧资源、需要临时验证」的场景；用了复杂皮肤的项目仍可能缺附件。

---

## 安装

### 方式一：命令行安装（推荐）

```powershell
code --install-extension spine-skel-version-patcher-0.2.1.vsix
```

### 方式二：VS Code 界面

扩展面板右上角 `…` → **从 VSIX 安装…** → 选择 `.vsix` 文件。

### 方式三：仓库自带脚本

```powershell
pwsh -File .\install.ps1            # 安装（优先走 code CLI，没有 CLI 则复制目录）
pwsh -File .\install.ps1 -Uninstall  # 卸载
```

安装后**完全退出 VS Code 再打开**（不是重载窗口），扩展才会被加载。

---

## 用法

### 打开即修

双击任意 `.skel` / `.skel.bytes` / `.skel.json`，文件会用 **「Spine 骨骼版本面板」** 打开（只读，不会把二进制显示成乱码，也不会误保存写坏文件）。

如果版本命中待替换列表，面板会自动完成替换，并显示 `3.8.75 → 3.8.96`。

### 面板上的按钮

| 按钮 | 作用 |
| --- | --- |
| **立即修复** | 手动执行替换（`autoFixOnOpen` 关掉时用） |
| **从备份还原** | 用 `.bak` 恢复原文件，把标签改回去 |
| **在文件夹中显示** | 打开资源管理器定位到该文件 |
| **重新检测** | 重新读盘、刷新面板状态 |
| **English / 中文** | 一键切换面板语言（写回设置，所有面板同步） |

### 命令面板（`Ctrl+Shift+P`）

| 命令 | 作用 |
| --- | --- |
| `Spine: 修复当前 skel 文件` | 修当前文件；没有活动文件时弹出列表让你选 |
| `Spine: 修复工作区内所有 skel 文件` | 批量修复，结束弹汇总（扫描 N 个、修复 M 个） |
| `Spine: 扫描工作区的 skel 文件` | 列出所有骨骼文件与版本、状态，可逐个打开或一键全修 |
| `Spine: 从备份还原当前 skel 文件` | 还原 |
| `Spine: 查看修复日志` | 打开输出面板 `Spine skel` |
| `Spine: 切换面板中英文` | 同上 |

资源管理器里右键 `.skel` 文件，也有「修复」和「从备份还原」。

---

## 安全设计

- **只改版本字段**：按 Spine 的 `varint(字节数 + 1) + UTF-8` 规则精确定位第 2 个字符串，其余字节一个不动；长度变化时重算长度前缀并整体平移后面的数据。
- **写后自检**：替换完立刻重新解析，校验「版本已改、hash 未变、版本之后的数据逐字节相同」，任一条不满足就**不写盘**并报错。
- **先备份**：默认生成 `<原文件>.bak`（已存在则不覆盖，保护你更早的备份）。
- **原子写入**：先写临时文件再改名，中途失败不会留下半个文件。
- **只读面板**：骨骼文件不会被当成文本编辑器打开，避免误保存破坏二进制。

---

## 配置项

| 设置 | 默认 | 说明 |
| --- | --- | --- |
| `spineSkel.targetVersion` | `3.8.96` | 修复后写入的版本；建议与你项目的运行时一致（如 `3.8.99`） |
| `spineSkel.sourceVersions` | `["3.8.75"]` | 需要被替换的版本列表；填 `[]` 表示任何版本都改 |
| `spineSkel.autoFixOnOpen` | `true` | 用面板打开时自动修复 |
| `spineSkel.createBackup` | `true` | 生成 `.bak` 备份 |
| `spineSkel.exclude` | `["**/node_modules/**","**/.git/**"]` | 批量扫描/修复时排除的 glob |
| `spineSkel.language` | `auto` | `auto` / `zh-cn` / `en` |
| `spineSkel.autoDetectProjectVersion` | `true` | 启动时从项目里猜运行时版本并提示采用 |
| `spineSkel.notifyOnFix` | `true` | 修复后弹提示 |

### 自动识别项目运行时版本

启动时会读这些地方，找 **3.8.76 及以上**的 3.8.x 版本，命中就提示「是否作为目标版本」：

- Unity 的 `Packages/manifest.json`（`com.esotericsoftware.spine.*` 依赖，支持 `#3.8.99` 和 `?path=` 形式的 git 依赖）
- `spine-unity` / `spine-core` 的 `package.json`
- `node_modules/@esotericsoftware/spine-*` 的 `package.json`

**不会**建议 4.x：二进制格式跨大版本不兼容，把 3.8 文件的标签改成 4.x 只会解析失败。

---

## 还原

改回原样有三种方式：

1. 面板上点 **从备份还原**；
2. 命令 `Spine: 从备份还原当前 skel 文件`；
3. 手动把 `hero.skel.bak` 拷回 `hero.skel`。

---

## 开发与测试

无需构建，纯 CommonJS，拷进扩展目录即可运行。

```powershell
node --test test/patch.test.js test/i18n.test.js test/panel.test.js test/detect.test.js test/util.test.js test/e2e.test.js
node tools/make-vsix.js     # 打包 VSIX
node tools/make-demo.js     # 生成 demo 骨骼 + 面板预览页
```

测试覆盖 79 个用例：

- `test/patch.test.js`（20）字节级替换、varint、BOM、JSON 定位、自检、异常输入
- `test/i18n.test.js`（7）语言判定、占位符、中英字典键一致性
- `test/panel.test.js`（12）CSP、nonce、文案、按钮状态、HTML 转义
- `test/detect.test.js`（14）Unity manifest / package.json 解析、版本挑选
- `test/util.test.js`（7）glob、格式化
- `test/e2e.test.js`（19）用 vscode API 桩按真实契约真跑「openCustomDocument → 打开 → 自动修复 → 备份 → 还原 → 批量 → 排除规则」

### 目录结构

```
src/patch.js       核心：解析与原地改写版本标签（二进制 / JSON）
src/extension.js   激活、只读自定义编辑器、命令、状态栏、日志
src/panelHtml.js   面板 HTML（CSP + nonce）
src/i18n.js        中英文案
src/detect.js      项目运行时版本识别
src/util.js        glob、格式化等小工具
test/              测试与 vscode API 桩
tools/make-vsix.js 无依赖 VSIX 打包脚本
tools/make-demo.js 生成 demo 骨骼与面板预览页
demo/              hero.skel / hero.skel.json（版本 3.8.75，可直接双击试）
preview/           面板外观预览（浏览器直接打开）
```

### 先看外观

`preview/` 里的四个 HTML 是中英 × 可修复/已修复四种状态的真实面板输出（用同一份 `panelHtml.js` 生成），用浏览器打开即可预览，不必启动 VS Code。

---

## 已知限制

- 只处理本地文件（`file://`）。
- 只改版本标签，不改数据本身；3.8.75 导出器的 skins bug 依然存在。
- 二进制格式跨大版本不兼容，本插件不做格式转换。
- 面板文案跟随 `spineSkel.language`；扩展名、命令标题、设置项描述跟随 VS Code 显示语言（`package.nls*.json` 机制）。

作者：3X科技、DeepSeek

0.2.1
修复 0.2.0 打开骨骼文件时报错的问题。

修复
补上 openCustomDocument：VS Code 的只读自定义编辑器契约（CustomReadonlyEditorProvider）要求先 openCustomDocument(uri) 再 resolveCustomEditor(document, panel)，0.2.0 只实现了后者，双击 .skel 会抛 TypeError: s.provider.openCustomDocument is not a function，面板打不开。现已实现，并新增 SkeletonDocument 承载文档对象。
测试
端到端测试改为按 VS Code 的真实契约驱动：先 openCustomDocument，再 resolveCustomEditor，并校验返回的文档带 uri 与 dispose()。
新增「契约校验本身有效」用例：故意传一个缺 openCustomDocument 的 provider，确认会被当场抓住，防止测试桩再次变得过于宽松。
单测 79 个，全部通过。
0.2.0
从零重写，功能与易用性大幅增强。

新增
只读版本面板：.skel / .skel.bytes / .skel.json 默认用它打开，显示文件路径、格式、大小、hash、当前/目标版本、备份状态，并提供「立即修复 / 从备份还原 / 在文件夹中显示 / 重新检测」。
面板内语言切换按钮：中文 ⇄ English 一键切换，写回设置并同步所有已打开的面板。
工作区扫描命令：列出全部骨骼文件及版本、状态，支持逐个打开或一键全修。
批量修复汇总：结束提示「扫描 N 个文件，修复 M 个」。
自动识别项目运行时版本：读取 Unity Packages/manifest.json、spine-unity / spine-core / @esotericsoftware/spine-* 的 package.json，提示采用 3.8.76+ 的版本作为目标，且拒绝建议 4.x。
状态栏：显示上次修复结果，点击可扫描工作区。
文本 .skel.json 支持：只替换 skeleton.spine（兼容 skeleton.version），保留缩进、BOM 与其余字段。
写后自检：替换后重新解析，校验版本、hash 与后续字节，任一不符则不写盘。
原子写入：临时文件 + 改名，避免中断留下半个文件。
排除规则：spineSkel.exclude 支持 glob，批量操作跳过 node_modules 等目录。
无依赖 VSIX 打包脚本：tools/make-vsix.js，不需要 vsce、不需要联网。
变更
备份后缀统一为 .bak，已存在时不覆盖。
配置项补齐：targetVersion、sourceVersions、autoFixOnOpen、createBackup、exclude、language、autoDetectProjectVersion、notifyOnFix。
命令标题、设置描述通过 package.nls.json / package.nls.zh-cn.json 本地化，跟随 VS Code 显示语言。
测试
77 个用例：逻辑单测 60 + 端到端 17（vscode API 桩，真实磁盘读写）。
0.1.0
加入中英文切换（auto / zh-cn / en）。
作者署名为 3X科技、DeepSeek。
0.0.1
首个版本：把 3.8.75 的版本标签改为 3.8.96，打开即修、自动备份。
