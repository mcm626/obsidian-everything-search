# Everything Search

Everything Search brings the fast Windows file index from [Everything](https://www.voidtools.com/) into a docked sidebar. Search results update while you type, and each result shows its file name, full path, size, and modification time when available.

The plugin is designed for Obsidian on Windows desktop. It connects to Everything through the local Everything HTTP Server JSON interface. Your files remain in their original locations until you explicitly import a copy into the current vault.

## Features

- Toggle the search sidebar with `Ctrl+Space` from the Obsidian window.
- Press `Ctrl+Space` again to close the plugin sidebar while keeping the query, results, and scroll position.
- Search automatically after a short pause while you type or paste.
- Match multi-word searches as ordered, partial text, so `Baidu Download` can find `BaiduNetdiskDownload`.
- Load more results as you approach the bottom of the list.
- Open files, folders, or their containing folder from the context menu.
- Copy a file's complete path from the context menu.
- Import a result into a selected vault folder from the context menu.
- Search destination folders with the same ordered partial matching, including names such as `BaiduNetdiskDownload` when you type `Baidu Download`.
- Drag a result onto a folder in the Obsidian file explorer to import it there.
- Detect an existing copy in the vault and reveal, select, scroll to, and highlight it in the file explorer.
- Keep an import record in the vault so later searches can find the imported copy.
- Open Markdown files from the vault in a new Obsidian tab.

## Requirements

- Windows desktop
- Obsidian 1.5.7 or newer
- Everything for Windows
- Everything HTTP Server enabled on the local computer

## Installation

1. Install Everything from the [official website](https://www.voidtools.com/).
2. In Everything, open **Tools → Options → HTTP Server** and enable the HTTP server. For local-only use, bind it to `127.0.0.1`.
3. In Obsidian, open **Settings → Community plugins**, search for **Everything Search**, and install it.
4. Enable the plugin in **Settings → Community plugins**.
5. If you install the release manually, extract `manifest.json`, `main.js`, and `styles.css` into `.obsidian/plugins/everything-search-sidebar/` inside the vault.

## Configuration

Open **Settings → Everything Search** to configure the Everything server URL. The default URL is `http://127.0.0.1:80`. Change the port when your Everything HTTP Server uses a different port.

The settings page also includes an **Open test page** button and a feedback email link.

## Usage

1. Focus the Obsidian window and press `Ctrl+Space` to open the sidebar.
2. Type a file name, extension, folder name, or other search text. Results update automatically after a short pause. Multi-word text uses ordered partial matching, so `Baidu Download` can find `BaiduNetdiskDownload`.
3. Press `Enter` when you want to refresh immediately. Clearing the search box clears the results.
4. Scroll near the bottom to load the next page, or use **Load more** when it is shown.
5. Press `Ctrl+Space` again to close the sidebar. Press `Esc` while the plugin has focus for the same action.

The shortcut is registered inside Obsidian. If Windows, another application, or an input method captures the combination first, assign another shortcut in **Settings → Hotkeys** by searching for **Toggle Everything Search Sidebar**.

## Importing and locating files

Right-click a result outside the vault and choose **Import into Obsidian vault**. Select the vault root or an existing folder. The destination picker uses ordered partial matching, so `Baidu Download` can find a folder named `BaiduNetdiskDownload`. You can also enter a new relative path such as `Assets/Audio`, then choose **Create and import**.

You can drag a result's name or icon onto a folder in the left file explorer. Dropping on empty space imports to the vault root. Dropping on a note or its filename does not start an import.

The import operation copies the original file and never overwrites an existing file. If a file with the same name already exists, the new copy receives a numbered name. Existing vault files and previously imported files are located instead of being copied again.

For files outside the vault, the plugin first checks its import record. If there is no record, it compares files with the same name and size and can inspect their contents. Large-file comparisons may take longer. The record stores a digest of the source path and the vault-relative destination in the plugin data file.

The file explorer is expanded to the matching folder, then the existing or newly imported file is selected and highlighted. The current note stays open.

## Notes

- Import is a one-time copy. Changes to the original file are not synchronized automatically.
- The import workflow handles individual files and does not batch-import folders.
- If an attachment type is missing from the left file explorer, enable the core **File explorer** plugin and check its filters and file-type visibility options.
- The plugin also has an optional embedded webpage mode. The default lightweight result list is recommended for the complete Obsidian integration.

## Feedback

Feedback email: [mcm62_hq4kskhtm7@aka.yeah.net](mailto:mcm62_hq4kskhtm7@aka.yeah.net)

---

# 中文说明

Everything Search 将 [Everything](https://www.voidtools.com/) 的 Windows 文件索引接入 Obsidian 右侧栏。输入时自动搜索，结果显示文件名、完整路径以及可用的大小和修改时间。

## 功能

- 在 Obsidian 主窗口按 **Ctrl+空格** 打开侧栏，再按一次关闭侧栏。
- 右键打开文件、文件夹、在资源管理器中显示或复制完整路径。
- 右键选择导入位置，也可以拖动到左侧库文件夹。
- 已存在的库内文件会直接定位、选中并高亮。
- 输入或粘贴后自动搜索，接近底部时加载下一页。

## 安装与配置

1. 在 Everything 的“工具 → 选项 → HTTP Server”中启用服务，建议绑定到 `127.0.0.1`。
2. 在 Obsidian 的“设置 → 社区插件”中搜索 **Everything Search** 并安装。
3. 在“设置 → Everything Search”中检查服务器地址，默认是 `http://127.0.0.1:80`。

反馈邮箱：[mcm62_hq4kskhtm7@aka.yeah.net](mailto:mcm62_hq4kskhtm7@aka.yeah.net)
