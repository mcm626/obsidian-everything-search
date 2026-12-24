const { Plugin, ItemView, PluginSettingTab, Setting, Notice, Menu, setIcon } = require("obsidian");
const http = require("http");
const https = require("https");
const path = require("path");
const fs = require("fs");
const { createHash } = require("crypto");
const { shell } = require("electron");
const { clipboard } = require("electron");

const VIEW_TYPE_EVERYTHING = "everything-search-sidebar-view";
const TOGGLE_ID = "open-everything-search-sidebar";
const INPUT_DELAY = 150;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const DEFAULT_SETTINGS = {
  serverUrl: "http://127.0.0.1:80",
  resultCount: 100,
  viewMode: "list",
  lastQuery: "",
  lastScrollTop: 0,
  lastLoadedCount: 0,
};

function vaultRelative(root, absolute) {
  if (!root || !path.isAbsolute(absolute)) return null;
  const rel = path.relative(root, absolute);
  if (!rel || path.isAbsolute(rel) || rel === ".." || rel.startsWith(".." + path.sep)) return null;
  return rel.split(path.sep).join("/");
}

function sourceKey(filename) {
  return createHash("sha256").update(path.normalize(filename).toLowerCase()).digest("hex");
}

// Only read potential duplicates. Keep memory bounded even for large media files.
async function contentsMatch(source, candidate, size) {
  const a = await fs.promises.open(source, "r");
  let b;
  try {
    b = await fs.promises.open(candidate, "r");
    const [left, right] = await Promise.all([a.stat(), b.stat()]);
    if (!left.isFile() || !right.isFile() || left.size !== size || right.size !== size) return false;
    const length = Math.min(1024 * 1024, size);
    const first = Buffer.alloc(length), second = Buffer.alloc(length);
    for (let offset = 0; offset < size; offset += length) {
      const count = Math.min(length, size - offset);
      const [x, y] = await Promise.all([a.read(first, 0, count, offset), b.read(second, 0, count, offset)]);
      if (x.bytesRead !== count || y.bytesRead !== count || first.compare(second, 0, count, 0, count)) return false;
    }
    return true;
  } finally {
    await Promise.all([a.close(), b?.close()]);
  }
}

function validFolder(folder) {
  return typeof folder === "string" && (folder === "" || folder.split("/").every(part =>
    part.length > 0 && part.length <= 255 && part === part.trim() &&
    !/^[.]|[.]$|[\\<>:"|?*\x00-\x1f]|^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(part)));
}

function matchesOrderedTerms(value, query) {
  let position = 0;
  for (const term of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const found = value.toLowerCase().indexOf(term, position);
    if (found < 0) return false;
    position = found + term.length;
  }
  return true;
}

function folderChoices(paths, input) {
  const query = input.trim().replace(/\\/g, "/");
  const lower = query.toLowerCase();
  const results = paths.filter(p => matchesOrderedTerms(p, query))
    .map(folder => ({folder}));
  const exact = results.findIndex(item => item.folder.toLowerCase() === lower);
  if (exact > 0) results.unshift(...results.splice(exact, 1));
  results.splice(99);
  if (!query || query === "/" || "库根目录".includes(query)) results.unshift({folder: ""});
  if (query && validFolder(query) && exact < 0 && query !== "库根目录") {
    results.push({folder: query, create: true});
  }
  return results;
}

class VaultFiles {
  constructor(plugin) {
    this.plugin = plugin;
    this.app = plugin.app;
    this.vault = plugin.app.vault;
    this.root = this.vault.adapter.getBasePath();
    this.imports = plugin.settings.imports ??= {};
    this.pending = new Set();
  }

  trackChange(oldPath, newPath) {
    let changed = false;
    for (const [key, dest] of Object.entries(this.imports)) {
      if (dest !== oldPath && !dest.startsWith(oldPath + "/")) continue;
      if (newPath) this.imports[key] = newPath + dest.slice(oldPath.length);
      else delete this.imports[key];
      changed = true;
    }
    if (changed) void this.plugin.saveSettings();
  }

  async locate(source) {
    const internal = vaultRelative(this.root, source);
    if (internal) return this.vault.getAbstractFileByPath(internal)?.path ?? internal;
    const recorded = this.imports[sourceKey(source)];
    if (recorded && this.vault.getAbstractFileByPath(recorded)) return recorded;

    const name = path.basename(source).toLowerCase();
    const possible = this.vault.getFiles().filter(file => file.name.toLowerCase() === name);
    if (!possible.length) return null;
    const stat = await fs.promises.stat(source);
    for (const file of possible) {
      if (file.stat.size !== stat.size) continue;
      if (await contentsMatch(source, path.join(this.root, file.path), stat.size)) return file.path;
    }
    return null;
  }

  chooseFolder(source) {
    const { SuggestModal } = require("obsidian");
    const files = this;
    const folders = this.vault.getAllFolders?.(false) ??
      this.vault.getAllLoadedFiles().filter(file => Array.isArray(file.children));
    const paths = folders.map(f => f.path).filter(p => p && validFolder(p))
      .sort((a, b) => a.localeCompare(b, "zh-CN", {numeric: true}));
    const picker = new class extends SuggestModal {
      getSuggestions(input) { return folderChoices(paths, input); }
      renderSuggestion(item, el) {
        el.addClass("everything-search-destination");
        const icon = item.create ? "folder-plus" : item.folder ? "folder" : "vault";
        setIcon(el.createSpan(), icon);
        el.createSpan({text: item.folder || "库根目录"});
        if (item.create) el.createSpan({cls: "es-create-label", text: "新建并导入"});
      }
      onChooseSuggestion(item) {
        if (!files.plugin.unloaded) void files.importFile(source, item.folder, item.create);
      }
    }(this.app);
    picker.limit = 101;
    picker.emptyStateText = "请输入有效的库内文件夹路径";
    picker.setPlaceholder("搜索文件夹，或输入新路径，如 素材/音效");
    picker.setInstructions([{command: "Enter", purpose: "导入所选位置"}, {command: "Esc", purpose: "取消"}]);
    const title = picker.modalEl.createDiv({cls: "everything-search-import-title"});
    title.createEl("strong", {text: "选择导入位置"});
    title.createSpan({text: path.basename(source), attr: {title: source}});
    picker.modalEl.prepend(title);
    picker.open();
  }

  async destination(folder, create) {
    if (!validFolder(folder)) throw new Error("请选择有效的库内文件夹。");
    const root = await fs.promises.realpath(this.root);
    let rel = "";
    for (const part of folder ? folder.split("/") : []) {
      rel = rel ? rel + "/" + part : part;
      if (!this.vault.getFolderByPath(rel)) {
        if (!create) throw new Error("目标文件夹已不存在，请重新选择。");
        if (this.vault.getAbstractFileByPath(rel)) throw new Error("路径中有同名文件：" + rel);
        await this.vault.createFolder(rel);
      }
      const actual = await fs.promises.realpath(path.join(this.root, rel));
      const inside = vaultRelative(root, actual);
      if (!inside || !validFolder(inside)) throw new Error("不能导入到库外或隐藏目录。");
    }
    return path.join(this.root, folder);
  }

  async importFile(source, folder, create = false) {
    const key = sourceKey(source);
    if (this.pending.has(key)) return;
    this.pending.add(key);
    try {
      const existing = await this.locate(source);
      if (existing) {
        new Notice("库中已有此文件，已定位到 " + existing);
        return await this.reveal(existing);
      }
      const name = path.basename(source);
      if (!path.isAbsolute(source) || name.startsWith(".") || name.includes(":") ||
          !(await fs.promises.stat(source)).isFile()) {
        throw new Error("仅支持导入普通文件，不能导入隐藏配置或文件夹。");
      }
      const target = path.join(await this.destination(folder, create), name);
      const rel = vaultRelative(this.root, target);
      if (!rel || rel.split("/").some(part => part.startsWith("."))) {
        throw new Error("请指定库内的普通文件夹。");
      }
      // Let the desktop vault watcher index the copy. COPYFILE_EXCL protects even
      // files created concurrently by another process.
      const parsed = path.parse(target);
      let dest = target;
      for (let n = 1; ; n++) {
        try {
          await fs.promises.copyFile(source, dest, fs.constants.COPYFILE_EXCL);
          break;
        } catch (error) {
          if (error.code !== "EEXIST" || n > 1000) throw error;
          dest = path.join(parsed.dir, parsed.name + " (" + n + ")" + parsed.ext);
        }
      }
      const saved = vaultRelative(this.root, dest);
      this.imports[key] = saved;
      await this.plugin.saveSettings();
      new Notice("已导入到 " + saved);
      await this.reveal(saved, true);
    } catch (err) {
      new Notice("导入失败，" + err.message);
    } finally {
      this.pending.delete(key);
    }
  }

  async reveal(rel, justCopied = false) {
    try {
      const ws = this.app.workspace;
      let leaf = ws.getLeavesOfType("file-explorer").find(l => l.getRoot() === ws.leftSplit);
      if (!leaf) {
        leaf = ws.getLeftLeaf(false);
        if (!leaf) throw new Error("请先启用 Obsidian 的「文件列表」核心插件。");
        await leaf.setViewState({type: "file-explorer"});
      }
      await ws.revealLeaf(leaf);
      const view = leaf.view;
      if (typeof view.revealInFolder !== "function") throw new Error("请检查「文件列表」核心插件是否启用。");
      const deadline = Date.now() + (justCopied ? 4000 : 700);
      while (!this.plugin.unloaded && Date.now() < deadline) {
        const file = this.vault.getAbstractFileByPath(rel);
        if (file && (!view.fileItems || view.fileItems[file.path])) {
          ws.setActiveLeaf(leaf, {focus: true});
          view.revealInFolder(file);
          const item = view.fileItems?.[file.path];
          if (item && view.tree?.selectItem && view.tree?.clearSelectedDoms) {
            view.tree.clearSelectedDoms();
            view.tree.selectItem(item);
          }
          // Obsidian virtualizes long lists. Wait for the revealed row to mount.
          for (let i = 0; i < 18 && !this.plugin.unloaded; i++) {
            await wait(40);
            const row = item?.selfEl || view.containerEl.querySelector('[data-path="' + CSS.escape(file.path) + '"]');
            if (!row?.isConnected || !row.getClientRects().length) continue;
            row.scrollIntoView({block: "nearest"});
            this.clearHighlight();
            row.classList.add("everything-search-located");
            this.highlight = row;
            this.timer = setTimeout(() => this.clearHighlight(), 2600);
            return;
          }
          break;
        }
        await wait(60);
      }
      if (!this.plugin.unloaded) new Notice("文件列表中暂未显示 " + rel + "，请检查筛选条件或「显示所有类型的文件」设置。", 7000);
    } catch (err) {
      new Notice("无法定位文件，" + err.message);
    }
  }

  clearHighlight() {
    clearTimeout(this.timer);
    this.highlight?.classList.remove("everything-search-located");
    this.highlight = null;
  }
}

function formatFileSize(value) {
  const bytes = Number(value);
  if (!Number.isFinite(bytes) || bytes < 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let size = bytes;
  let unit = -1;
  do {
    size /= 1024;
    unit += 1;
  } while (size >= 1024 && unit < units.length - 1);
  return `${size.toFixed(size >= 100 ? 0 : size >= 10 ? 1 : 2)} ${units[unit]}`;
}

function formatModifiedDate(value) {
  const filetime = Number(value);
  if (!Number.isFinite(filetime) || filetime <= 0) return "";
  const date = new Date((filetime - 116444736000000000) / 10000);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
}

function toEverythingQuery(query) {
  const value = query.trim();
  if (!value || /[:=<>!|"*?]/.test(value)) return value;
  const terms = value.split(/\s+/).filter(Boolean);
  return terms.length > 1 ? `*${terms.join("*")}*` : value;
}

function queryEverything(serverUrl, query, resultCount, offset, onRequest) {
  let endpoint;
  try {
    endpoint = new URL(serverUrl.trim());
  } catch {
    return Promise.reject(new Error("服务器地址无效，请在插件设置中检查地址。"));
  }
  if (endpoint.protocol !== "http:" && endpoint.protocol !== "https:") {
    return Promise.reject(new Error("服务器地址需要以 http:// 或 https:// 开头。"));
  }
  endpoint.pathname = "/";
  endpoint.search = "";
  endpoint.searchParams.set("search", toEverythingQuery(query));
  endpoint.searchParams.set("offset", String(offset));
  endpoint.searchParams.set("count", String(resultCount));
  endpoint.searchParams.set("json", "1");
  endpoint.searchParams.set("path_column", "1");
  endpoint.searchParams.set("size_column", "1");
  endpoint.searchParams.set("date_modified_column", "1");

  const transport = endpoint.protocol === "https:" ? https : http;
  const auth = endpoint.username || endpoint.password
    ? `${decodeURIComponent(endpoint.username)}:${decodeURIComponent(endpoint.password)}`
    : undefined;
  endpoint.username = "";
  endpoint.password = "";

  return new Promise((resolve, reject) => {
    const request = transport.get(endpoint, {
      headers: { Accept: "application/json" },
      auth,
      timeout: 10000,
    }, (response) => {
      const chunks = [];
      response.on("error", reject);
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => {
        const body = Buffer.concat(chunks).toString("utf8");
        if (response.statusCode < 200 || response.statusCode >= 300) {
          reject(new Error(`Everything 返回 HTTP ${response.statusCode}。`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch {
          reject(new Error("Everything 返回的内容不是有效 JSON。请检查 HTTP Server 版本和设置。"));
        }
      });
    });
    onRequest?.(request);
    request.on("timeout", () => request.destroy(new Error("连接 Everything 超时。")));
    request.on("error", reject);
  });
}

class EverythingSearchView extends ItemView {
  constructor(leaf, plugin) {
    super(leaf);
    this.plugin = plugin;
    this.frame = null;
    this.searchInput = null;
    this.status = null;
    this.results = null;
    this.activeRequest = null;
    this.requestNumber = 0;
    this.lastQuery = "";
    this.loadedCount = 0;
    this.totalResults = 0;
    this.loadingMore = false;
    this.loadMoreButton = null;
    this.restoringState = false;
    this.saveTimer = null;
    this.inputTimer = null;
    this.composing = false;
    this.paused = false;
  }

  getViewType() { return VIEW_TYPE_EVERYTHING; }
  getDisplayText() { return "Everything 搜索"; }
  getIcon() { return "search"; }

  async onOpen() {
    const container = this.contentEl;
    container.empty();
    container.addClass("everything-search-view");

    const header = container.createDiv({ cls: "everything-search-header" });
    const form = header.createEl("form", { cls: "everything-search-form" });
    setIcon(form.createSpan({ cls: "everything-search-lens" }), "search");
    this.searchInput = form.createEl("input", {
      attr: {
        type: "search",
        placeholder: "实时搜索文件和文件夹…",
        "aria-label": "Everything 搜索",
      },
    });
    this.searchInput.autocomplete = "off";
    this.registerDomEvent(container, "focusin", () => this.resume());
    this.lastQuery = this.plugin.settings.lastQuery || "";
    this.searchInput.value = this.lastQuery;
    this.registerDomEvent(container, "keydown", (event) => {
      if (event.key === "Escape" && !this.composing && !event.isComposing && event.keyCode !== 229) {
        event.preventDefault();
        event.stopPropagation();
        this.plugin.closeSearchView(this.leaf);
      }
    });
    this.searchInput.addEventListener("compositionstart", () => {
      this.composing = true;
      clearTimeout(this.inputTimer);
    });
    this.searchInput.addEventListener("compositionend", () => {
      this.composing = false;
      this.queueSearch();
    });
    this.searchInput.addEventListener("input", (event) => {
      if (!this.composing && !event.isComposing) this.queueSearch();
    });
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (!this.composing) this.search(this.searchInput.value);
    });

    this.status = header.createDiv({ cls: "everything-search-status" });
    if (this.plugin.settings.viewMode === "web") {
      this.frame = container.createEl("iframe", {
        cls: "everything-search-frame",
        attr: { title: "Everything 搜索结果", referrerpolicy: "no-referrer", loading: "lazy" },
      });
    } else {
      this.results = container.createDiv({ cls: "everything-search-results" });
      this.results.addEventListener("scroll", () => {
        if (!this.results || this.paused || this.inputTimer || !this.results.clientHeight) return;
        if (!this.restoringState) this.scheduleSaveState();
        if (!this.restoringState && this.results.scrollTop + this.results.clientHeight >= this.results.scrollHeight - 160) {
          this.loadNextPage();
        }
      });
    }
    this.status.setText("输入即搜索 · Esc 收起");
    if (this.lastQuery) this.search(this.lastQuery, true);
  }

  cancelQuery() {
    clearTimeout(this.inputTimer);
    this.inputTimer = null;
    this.requestNumber++;
    this.activeRequest?.destroy(new Error("搜索已取消"));
    this.activeRequest = null;
    this.loadingMore = false;
    this.restoringState = false;
  }

  queueSearch() {
    if (!this.searchInput || this.paused) return;
    this.cancelQuery();
    const query = this.searchInput.value;
    if (!query.trim()) return this.search("");
    this.status.setText("正在搜索…");
    this.inputTimer = setTimeout(() => this.search(query), INPUT_DELAY);
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    clearTimeout(this.saveTimer);
    this.resumeSearch = Boolean(this.inputTimer || this.loadingMore || this.composing);
    this.composing = false;
    this.captureState();
    this.cancelQuery();
    void this.plugin.saveSettings();
  }

  onResize() {
    if (this.paused && !this.app.workspace.rightSplit.collapsed && this.contentEl.clientWidth) this.resume();
  }

  resume() {
    if (!this.paused || !this.searchInput) return;
    this.paused = false;
    if (this.resumeSearch) {
      this.resumeSearch = false;
      this.search(this.searchInput.value, true);
    }
  }

  async onClose() {
    this.pause();
    this.frame = null;
    this.searchInput = null;
    this.status = null;
    this.results = null;
    this.loadMoreButton = null;
  }

  captureState() {
    const s = this.plugin.settings;
    const query = this.searchInput?.value ?? this.lastQuery;
    s.lastQuery = query;
    if (query !== this.lastQuery) {
      s.lastScrollTop = s.lastLoadedCount = 0;
    } else if (this.results && !this.restoringState && this.results.clientHeight) {
      s.lastScrollTop = this.results.scrollTop;
      s.lastLoadedCount = this.loadedCount;
    }
  }

  scheduleSaveState() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      if (this.inputTimer || this.composing || this.paused) return;
      this.captureState();
      void this.plugin.saveSettings();
    }, 350);
  }

  focusSearch() {
    this.searchInput?.focus();
    this.searchInput?.select();
  }

  async search(query, restore = false) {
    if (!this.searchInput || this.paused) return;
    this.cancelQuery();
    if (!query.trim()) query = "";
    this.lastQuery = query;
    this.restoringState = restore;
    this.plugin.settings.lastQuery = query;
    if (!restore) {
      this.plugin.settings.lastScrollTop = 0;
      this.plugin.settings.lastLoadedCount = 0;
    }
    this.scheduleSaveState();
    this.results?.empty();
    if (this.results) this.results.scrollTop = 0;
    this.loadedCount = 0;
    this.totalResults = 0;
    this.loadMoreButton = null;
    if (!query) {
      if (this.frame) this.frame.src = "about:blank";
      this.restoringState = false;
      this.status.setText("输入即搜索 · Esc 收起");
      return;
    }
    const base = this.plugin.settings.serverUrl.trim().replace(/\/+$/, "");
    if (!/^https?:\/\//i.test(base)) {
      this.status?.setText("服务器地址需要以 http:// 或 https:// 开头。");
      return;
    }
    if (this.frame) {
      const params = new URLSearchParams({
        search: toEverythingQuery(query),
        offset: "0",
        count: String(this.plugin.settings.resultCount),
      });
      this.status?.setText(`搜索：${query || "（空查询）"}`);
      this.frame.src = `${base}/?${params.toString()}`;
      this.restoringState = false;
      return;
    }

    this.status?.setText("正在搜索 Everything…");
    const restoreCount = restore ? Math.max(this.plugin.settings.lastLoadedCount || 0, this.plugin.settings.resultCount) : 0;
    await this.fetchPage(this.requestNumber, 0, false, restoreCount);
  }

  async fetchPage(thisRequest, offset, append, restoreCount = 0) {
    if (!this.results || this.loadingMore) return;
    this.loadingMore = true;
    if (this.loadMoreButton) {
      this.loadMoreButton.setText("正在加载…");
      this.loadMoreButton.disabled = true;
    }
    try {
      const data = await queryEverything(
        this.plugin.settings.serverUrl.trim(),
        this.lastQuery,
        this.plugin.settings.resultCount,
        offset,
        (request) => {
          this.activeRequest = request;
        },
      );
      if (thisRequest !== this.requestNumber || !this.results) return;
      this.activeRequest = null;
      this.loadingMore = false;
      this.showResults(data, offset, append);
      if (restoreCount > this.loadedCount && this.loadedCount < this.totalResults) {
        await this.fetchPage(thisRequest, this.loadedCount, true, restoreCount);
      } else if (restoreCount) {
        this.restoringState = false;
        this.results.scrollTop = Math.min(this.plugin.settings.lastScrollTop || 0, this.results.scrollHeight);
      }
    } catch (error) {
      if (thisRequest !== this.requestNumber || !this.results) return;
      this.activeRequest = null;
      this.loadingMore = false;
      if (restoreCount) this.restoringState = false;
      if (append) {
        this.status?.setText(`继续加载失败：${error.message}`);
        if (this.loadMoreButton) {
          this.loadMoreButton.setText("重试加载");
          this.loadMoreButton.disabled = false;
        }
      } else {
        this.status?.setText(`${error.message} 请确认 Everything HTTP Server 已启用，并检查插件设置中的地址。`);
      }
    }
  }

  loadNextPage() {
    if (this.paused || this.inputTimer || this.restoringState || this.loadingMore || this.loadedCount >= this.totalResults || !this.results) return;
    this.fetchPage(this.requestNumber, this.loadedCount, true);
  }

  showResults(data, offset, append) {
    const items = Array.isArray(data?.results) ? data.results : [];
    this.totalResults = Number.isFinite(Number(data?.totalResults)) ? Number(data.totalResults) : offset + items.length;
    this.loadedCount = Math.max(this.loadedCount, offset + items.length);
    if (!items.length) this.totalResults = this.loadedCount;
    this.loadMoreButton?.remove();
    this.loadMoreButton = null;
    if (!append) this.results?.empty();
    if (items.length === 0 && !append) {
      this.status?.setText("没有找到匹配项。");
      this.results?.createDiv({ cls: "everything-search-empty", text: "没有找到匹配项。" });
      return;
    }

    for (const item of items) this.appendResult(item);
    const totalLabel = this.totalResults > this.loadedCount ? ` / ${this.totalResults}` : "";
    this.status?.setText(`已加载 ${this.loadedCount}${totalLabel} 条`);

    if (this.loadedCount < this.totalResults) {
      this.loadMoreButton = this.results.createEl("button", {
        cls: "everything-search-load-more",
        text: "继续加载",
        attr: { type: "button" },
      });
      this.loadMoreButton.addEventListener("click", () => this.loadNextPage());
    }
  }

  appendResult(item) {
    const fullPath = item.path ? `${item.path.replace(/[\\/]$/, "")}\\${item.name}` : item.name;
    const row = this.results.createDiv({ cls: "everything-search-result" });
    if (item.type === "file" && path.isAbsolute(fullPath)) {
      row.addClass("es-draggable");
      row.title = "拖到左侧文件夹导入，或右键选择位置";
      row.addEventListener("dragstart", event => event.preventDefault());
      row.addEventListener("pointerdown", event => this.plugin.beginDrag(event, row, fullPath));
    }
    const icon = row.createDiv({ cls: "everything-search-result-icon" });
    setIcon(icon, item.type === "folder" ? "folder" : "file");
    const details = row.createDiv({ cls: "everything-search-result-details" });
    const nameButton = row.createEl("button", {
      cls: "everything-search-result-name",
      text: item.name || fullPath,
      attr: { type: "button", title: fullPath },
    });
    nameButton.addEventListener("click", async () => {
      await this.openResult(fullPath);
    });
    details.appendChild(nameButton);
    details.createDiv({ cls: "everything-search-result-path", text: item.path || fullPath });
    const metadata = details.createDiv({ cls: "everything-search-result-meta" });
    const size = item.type === "folder" ? "" : formatFileSize(item.size);
    const modified = formatModifiedDate(item.date_modified);
    if (size) metadata.createSpan({ text: size });
    if (size && modified) metadata.createSpan({ cls: "everything-search-meta-separator", text: "·" });
    if (modified) metadata.createSpan({ text: modified });
    if (!size && !modified) metadata.addClass("is-empty");

    row.addEventListener("contextmenu", async (event) => {
      event.preventDefault();
      event.stopPropagation();
      const menu = new Menu();
      const files = this.plugin.vaultFiles;
      const token = this.menuToken = {};
      if (item.type === "file" && path.isAbsolute(fullPath)) {
        let existing;
        const slow = setTimeout(() => new Notice("正在核对库内同名文件…", 1800), 500);
        try {
          existing = await files.locate(fullPath);
        } catch (error) {
          console.warn("Everything: cannot compare local files", error);
        } finally {
          clearTimeout(slow);
        }
        if (token !== this.menuToken || !row.isConnected || this.paused) return;
        if (existing) {
          menu.addItem(entry => entry.setTitle("在 Obsidian 库中定位")
            .setIcon("locate-fixed").onClick(() => files.reveal(existing)));
        } else {
          menu.addItem(entry => entry.setTitle("导入到 Obsidian 库…")
            .setIcon("folder-input").onClick(() => files.chooseFolder(fullPath)));
        }
        menu.addSeparator();
      }
      menu.addItem((menuItem) => menuItem
          .setTitle("打开")
          .setIcon("external-link")
          .onClick(() => this.openResult(fullPath)))
        .addItem((menuItem) => menuItem
          .setTitle("在资源管理器中显示")
          .setIcon("folder-open")
          .onClick(() => shell.showItemInFolder(fullPath)))
        .addItem((menuItem) => menuItem
          .setTitle("复制完整路径")
          .setIcon("copy")
          .onClick(() => {
            clipboard.writeText(fullPath);
            new Notice("已复制完整路径");
          }))
        .showAtMouseEvent(event);
    });
  }

  async openResult(fullPath) {
    try {
      const rootPath = this.app.vault.adapter.getBasePath?.();
      if (rootPath) {
        const relativePath = path.relative(rootPath, fullPath);
        const outsideVault = relativePath === ".."
          || relativePath.startsWith(`..${path.sep}`)
          || path.isAbsolute(relativePath);
        if (!outsideVault && relativePath) {
          const vaultPath = relativePath.replace(/\\/g, "/");
          const file = this.app.vault.getAbstractFileByPath(vaultPath);
          if (file && file.extension?.toLowerCase() === "md") {
            await this.app.workspace.getLeaf("tab").openFile(file);
            return;
          }
        }
      }
    } catch (error) {
      console.warn("Unable to open result in Obsidian, falling back to Windows", error);
    }
    const error = await shell.openPath(fullPath);
    if (error) new Notice(`无法打开路径：${error}`);
  }
}

class EverythingSearchSettingTab extends PluginSettingTab {
  constructor(app, plugin) {
    super(app, plugin);
    this.plugin = plugin;
  }

  display() {
    const { containerEl } = this;
    containerEl.empty();
    containerEl.createEl("h2", { text: "Everything 搜索侧栏" });
    new Setting(containerEl)
      .setName("HTTP Server 地址")
      .setDesc("Everything HTTP Server 的本机地址。默认端口为 80，修改端口后请同步更新。")
      .addText((text) => text
        .setPlaceholder("http://127.0.0.1:80")
        .setValue(this.plugin.settings.serverUrl)
        .onChange(async (value) => {
          this.plugin.settings.serverUrl = value.trim() || DEFAULT_SETTINGS.serverUrl;
          await this.plugin.saveSettings();
        }));
    new Setting(containerEl)
      .setName("每次显示结果数")
      .setDesc("传给 Everything HTTP Server 的 count 参数。")
      .addText((text) => text
        .setPlaceholder("100")
        .setValue(String(this.plugin.settings.resultCount))
        .onChange(async (value) => {
          const parsed = Number.parseInt(value, 10);
          if (Number.isFinite(parsed) && parsed > 0) {
            this.plugin.settings.resultCount = Math.min(parsed, 1000);
            await this.plugin.saveSettings();
          }
        }));
    new Setting(containerEl)
      .setName("结果显示方式")
      .setDesc("轻量列表启动更快。Everything 网页模式保留原始网页界面。").addDropdown((dropdown) => dropdown
        .addOption("list", "轻量列表（推荐）")
        .addOption("web", "Everything 原网页")
        .setValue(this.plugin.settings.viewMode)
        .onChange(async (value) => {
          this.plugin.settings.viewMode = value;
          await this.plugin.saveSettings();
        }));
    new Setting(containerEl)
      .setName("测试连接")
      .setDesc("在默认浏览器中打开 Everything 本机搜索页，检查服务是否可访问。")
      .addButton((button) => button
        .setButtonText("打开测试页")
        .onClick(() => {
          const base = this.plugin.settings.serverUrl.trim().replace(/\/+$/, "");
          if (!/^https?:\/\//i.test(base)) {
            new Notice("地址需要以 http:// 或 https:// 开头");
            return;
          }
          window.open(`${base}/?search=`, "_blank", "noopener");
        }));
    new Setting(containerEl)
      .setName("反馈邮箱")
      .setDesc("遇到问题或有改进建议，可以发送邮件联系作者。")
      .addButton((button) => button
        .setButtonText("发送邮件")
        .onClick(() => window.open("mailto:mcm62_hq4kskhtm7@aka.yeah.net?subject=Everything%20Search%20反馈", "_blank")));
  }
}

module.exports = class EverythingSearchPlugin extends Plugin {
  async onload() {
    await this.loadSettings();
    this.vaultFiles = new VaultFiles(this);
    this.registerEvent(this.app.vault.on("rename", (file, oldPath) => this.vaultFiles.trackChange(oldPath, file.path)));
    this.registerEvent(this.app.vault.on("delete", file => this.vaultFiles.trackChange(file.path)));
    this.registerView(VIEW_TYPE_EVERYTHING, (leaf) => new EverythingSearchView(leaf, this));
    this.addSettingTab(new EverythingSearchSettingTab(this.app, this));
    this.addCommand({
      id: TOGGLE_ID,
      name: "切换 Everything 搜索侧栏",
      hotkeys: [{ modifiers: ["Ctrl"], key: " " }],
      callback: () => this.toggleSearchView(),
    });
    this.addRibbonIcon("search", "切换 Everything 搜索侧栏", () => this.toggleSearchView());
    this.bindSpace(window);
    this.registerEvent(this.app.workspace.on("window-open", (_, win) => this.bindSpace(win)));
  }

  onunload() {
    this.unloaded = true;
    this.endDrag();
    this.vaultFiles?.clearHighlight();
    this.app.workspace.detachLeavesOfType(VIEW_TYPE_EVERYTHING);
  }

  dropLocation(target) {
    const explorer = target?.closest?.('.workspace-leaf-content[data-type="file-explorer"]');
    if (!explorer || !target.closest(".nav-files-container")) return null;
    const row = target.closest(".tree-item-self[data-path], .nav-folder-title[data-path], .nav-file-title[data-path]");
    if (row) {
      const folder = row.dataset.path;
      if (!folder || !validFolder(folder) || !this.app.vault.getFolderByPath(folder)) return null;
      return {el: row, folder};
    }
    // Only the file list's empty background represents the root, never a file or header.
    if (target.closest(".tree-item-self, .nav-file, .nav-folder-title")) return null;
    return {el: target.closest(".nav-files-container"), folder: ""};
  }

  markDrop(target) {
    if (this.dropTarget === target?.el) return;
    this.dropTarget?.classList.remove("es-folder-target", "es-root-target");
    this.dropTarget = target?.el;
    this.dropTarget?.classList.add(target.folder ? "es-folder-target" : "es-root-target");
  }

  endDrag() {
    this.stopTracking?.();
    this.stopTracking = null;
    this.markDrop(null);
  }

  beginDrag(start, row, source) {
    if (start.button !== 0 || start.pointerType === "touch" || !start.isPrimary) return;
    this.endDrag();
    const doc = row.ownerDocument, win = doc.defaultView;
    const { pointerId, clientX: x, clientY: y } = start;
    let badge, dragging = false;
    const locate = e => this.dropLocation(doc.elementFromPoint(e.clientX, e.clientY));
    const move = e => {
      if (e.pointerId !== pointerId) return;
      if (!(e.buttons & 1) || !row.isConnected) return this.endDrag();
      if (!dragging) {
        if (Math.hypot(e.clientX - x, e.clientY - y) < 6) return;
        dragging = true;
        row.setPointerCapture?.(pointerId);
        badge = doc.body.createDiv({cls: "es-drag-badge"});
        badge.setText(path.basename(source));
        // Capturing the pointer can generate a click on the source after drop.
        const suppress = ev => { ev.preventDefault(); ev.stopImmediatePropagation(); };
        row.addEventListener("click", suppress, true);
        const remove = this.stopTracking;
        this.stopTracking = () => {
          remove();
          setTimeout(() => row.removeEventListener("click", suppress, true), 0);
        };
      }
      e.preventDefault();
      const target = locate(e);
      this.markDrop(target);
      badge.style.left = Math.min(e.clientX + 14, win.innerWidth - badge.offsetWidth - 8) + "px";
      badge.style.top = Math.min(e.clientY + 16, win.innerHeight - 42) + "px";
      badge.classList.toggle("is-allowed", !!target);
    };
    const up = e => {
      if (e.pointerId !== pointerId) return;
      const moved = dragging || Math.hypot(e.clientX - x, e.clientY - y) >= 6;
      const target = moved && e.button === 0 && row.isConnected ? locate(e) : null;
      this.endDrag();
      if (target) void this.vaultFiles.importFile(source, target.folder);
    };
    const cancel = () => this.endDrag();
    const escape = e => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopImmediatePropagation();
        cancel();
      }
    };
    const events = {pointermove: move, pointerup: up, pointercancel: cancel, blur: e => { if (e.target === win) cancel(); }, keydown: escape};
    for (const [type, fn] of Object.entries(events)) win.addEventListener(type, fn, true);
    this.stopTracking = () => {
      for (const [type, fn] of Object.entries(events)) win.removeEventListener(type, fn, true);
      if (row.hasPointerCapture?.(pointerId)) row.releasePointerCapture(pointerId);
      badge?.remove();
    };
  }

  hasSpaceBinding() {
    // Obsidian stores only user overrides in customKeys. An empty list means unbound.
    const id = this.manifest.id + ":" + TOGGLE_ID;
    const keys = this.app.hotkeyManager?.customKeys?.[id];
    return !Array.isArray(keys) || keys.some(({ key, modifiers }) =>
      (key === " " || key === "Space") && modifiers.length === 1 &&
      (modifiers[0] === "Ctrl" || modifiers[0] === "Mod"));
  }

  bindSpace(win) {
    // Catch the physical key before CodeMirror or a text field handles it.
    // Some IMEs consume keydown and deliver only the Space release.
    let down = false;
    const handle = (event) => {
      if (event.code !== "Space" && event.key !== " ") return;
      const release = event.type === "keyup";
      const seenDown = down;
      down = !release;
      if (release && seenDown) return;
      if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey ||
          event.defaultPrevented || !this.hasSpaceBinding()) return;
      if (win.document.querySelector(".modal-container, .prompt, .menu") ||
          event.target?.closest?.(".hotkey-settings-container, .vertical-tab-content")) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (!event.repeat) void this.toggleSearchView(win);
    };
    this.registerDomEvent(win, "keydown", handle, true);
    this.registerDomEvent(win, "keyup", handle, true);
    this.registerDomEvent(win, "blur", () => { down = false; });
  }

  closeSearchView(leaf) {
    const ws = this.app.workspace;
    const fromPanel = leaf.view.containerEl.contains(leaf.view.containerEl.ownerDocument.activeElement);
    leaf.view.pause?.();
    if (leaf.getRoot() === ws.rightSplit) ws.rightSplit.collapse();
    else leaf.detach();
    if (fromPanel) {
      const target = this.previousFocus;
      if (target?.isConnected && target.getClientRects().length) target.focus({ preventScroll: true });
      else ws.activeEditor?.editor?.focus();
    }
    this.previousFocus = null;
  }

  async switchView(win) {
    const ws = this.app.workspace;
    let leaf = ws.getLeavesOfType(VIEW_TYPE_EVERYTHING)[0];
    if (leaf && leaf.view instanceof EverythingSearchView &&
        (leaf.getRoot() !== ws.rightSplit || !ws.rightSplit.collapsed) &&
        leaf.view.containerEl.getClientRects().length) {
      this.closeSearchView(leaf);
      return;
    }
    this.previousFocus = win.document.activeElement;
    if (!leaf) {
      leaf = ws.getRightLeaf(false);
      if (!leaf) {
        new Notice("无法打开右侧栏。请先打开 Obsidian 右侧栏面板。");
        return;
      }
      await leaf.setViewState({ type: VIEW_TYPE_EVERYTHING });
    }
    if (this.unloaded) return;
    await ws.revealLeaf(leaf);
    if (!this.unloaded && leaf.view instanceof EverythingSearchView) {
      leaf.view.resume();
      leaf.view.focusSearch();
    }
  }

  toggleSearchView(win = window) {
    // Serialize quick taps while Obsidian creates or reveals the tab.
    this.switching = (this.switching || Promise.resolve()).then(() => {
      if (!this.unloaded) return this.switchView(win);
    }).catch((error) => {
      console.error("Everything sidebar", error);
      new Notice("无法切换 Everything 搜索侧栏");
    });
    return this.switching;
  }

  async loadSettings() {
    this.settings = Object.assign({}, DEFAULT_SETTINGS, await this.loadData());
  }

  saveSettings() {
    const snapshot = { ...this.settings };
    this.saving = (this.saving || Promise.resolve()).then(() => this.saveData(snapshot))
      .catch(error => console.warn("Everything sidebar: failed to save settings", error));
    return this.saving;
  }
};
