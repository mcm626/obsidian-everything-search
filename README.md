# Everything Search 1.4.0

Search your Windows files with [Everything](https://www.voidtools.com/) from a docked Obsidian sidebar. Results update as you type. Import files into a chosen vault folder, drag them into the file explorer, or jump to an existing copy.

Everything Search requires the Everything HTTP Server and runs on Obsidian for Windows desktop.

反馈邮箱：mcm62_hq4kskhtm7@aka.yeah.net

以下是中文使用说明。

适用于 Windows 桌面版 Obsidian 1.5.7 及以上，默认使用 Everything HTTP Server 的 JSON 接口。

## 在搜索结果里导入和定位文件

在轻量列表里可以用两种方式导入单个文件。两种方式都会保留原文件。同名但内容不同的文件会自动加上编号，已有文件不会被覆盖。

- **右键选择位置**。右键库外文件，选择「导入到 Obsidian 库…」。点击库根目录或已有文件夹即可复制。也可搜索文件夹，或输入新的相对路径，如 `素材/音效`，再选择「新建并导入」。按 Esc 取消。
- **鼠标拖拽**。在同一个 Obsidian 窗口中，按住右侧结果的文件名或图标，拖到左侧文件列表中的目标文件夹上松开。拖到文件列表的空白处会导入库根目录。拖到笔记正文或文件名上不会导入。按 Esc 可取消拖拽。
- **重复导入**。库内文件及已导入的文件只会定位到现有副本。若要移动副本，请从左侧文件列表中拖动该副本。
- **在 Obsidian 库中定位** 会展开左侧文件列表和上级文件夹，滚动到目标，选中并高亮。导入成功后也会自动定位。当前笔记保持打开。

库内文件按完整路径定位。对于库外文件，插件首先根据导入记录查找副本。没有记录时，会比对库内同名、同大小文件的内容。核对大文件可能需要一些时间。插件将来源路径的摘要与库内相对路径保存在本库的 data.json 中。导入是一次复制，后续修改不会自动同步。

此功能针对单个普通文件，不批量导入文件夹。若文件列表中看不到某种附件，请检查「文件列表」核心插件、列表筛选条件及「显示所有类型的文件」选项。选中和高亮适配了 Obsidian 1.16.2 的文件列表，后续如有界面变动可能需要调整。

## 使用

- 在 Obsidian 主窗口按 **Ctrl+空格** 展开右侧栏并选中搜索词。编辑笔记时同样可用。
- 再按一次直接收起整个右侧栏，保留查询、结果和滚动位置。焦点在插件里时也可以按 Esc 收起。其他侧栏标签不会被删除。
- 输入或粘贴后停顿 150 毫秒自动查询。中文输入法选词上屏后再搜，回车可立即刷新。清空搜索框会清空结果。
- 轻量列表接近底部时自动加载下一页，也可以点“继续加载”。每行显示文件名、路径及可用的大小、修改时间。
- 点击库内 Markdown 文件会在 Obsidian 新标签打开，其他文件和文件夹交给 Windows。右键可打开、在资源管理器中显示或复制完整路径。
- 最近一次查询和滚动位置保存在本库插件的 data.json 中。更新时保留这个文件即可。

## 安装与配置

1. 在 Everything 的“工具 → 选项 → HTTP Server”启用服务。仅供本机使用时建议将绑定接口设为 127.0.0.1。默认连接 http://127.0.0.1:80，其他端口可在插件设置中修改。
2. 新安装请将压缩包内的文件解压到库的 .obsidian/plugins/everything-search-sidebar/。升级请覆盖原插件目录内的同名文件，避免装两份。
3. 在 Obsidian 的“设置 → 第三方插件”启用 Everything Search Sidebar。若已启用，关闭后重新开启插件。
4. 可在快捷键设置中搜索“切换 Everything 搜索侧栏”。快捷键仅在 Obsidian 内生效。若系统或输入法完全截获组合键，可调整冲突的快捷键。

设置中的原网页模式也支持顶部输入框实时搜索。内嵌网页内部自行处理按键和分页，建议使用默认的轻量列表。
