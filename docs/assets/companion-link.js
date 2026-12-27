import {
  ENGINE,
  connectedEngine,
  engineLink,
} from "./engine-client.js?rev=cutroom5";

const offline =
  "这个浏览器还连不到本机制作机。请在运行浏览器的 Mac 上启动制作机；如果浏览器询问是否允许访问本地网络，请按需允许后重试。";
const localPage = () =>
  [ENGINE, "http://localhost:4188"].includes(location.origin);

export async function probeCompanion(get = fetch) {
  let res;
  try {
    res = await get(ENGINE + "/engine/ping", {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      redirect: "error",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(5500),
    });
  } catch {
    throw Error(offline);
  }
  const d = res.ok ? await res.json().catch(() => null) : null;
  if (d?.service !== "framefield-companion" || d.protocol !== 1)
    throw Error(
      "本机端口有响应，但没有识别到兼容的 Framefield 制作机。请查看启动说明，更新制作机后重试。",
    );
}

// The public page may check identity but cannot acquire a local session.
// Only a user gesture on the online branch opens the local consent window.
let connecting;
export function connectCompanion() {
  if (!connecting)
    connecting = connect().finally(() => {
      connecting = null;
    });
  return connecting;
}
async function connect() {
  if (localPage() || connectedEngine()) {
    try {
      return await engineLink();
    } catch {
      /* an offline companion or a restarted session can be recovered below */
    }
  }
  const dialog = document.createElement("dialog");
  dialog.className = "cr-connection";
  dialog.setAttribute("aria-labelledby", "cr-connect-title");
  dialog.innerHTML =
    '<div class="reelhead"><strong id="cr-connect-title">连接本机制作机</strong><button type="button" data-dismiss aria-label="关闭连接窗口">关闭 ×</button></div><div class="modalbody"><p role="status" aria-live="polite"></p><div class="subactions"><button type="button" class="btn purple sm" data-next disabled>正在检查…</button><a class="link" href="../engine-help.html" target="_blank" rel="noreferrer">启动与连接说明 ↗</a></div><details hidden><summary>授权窗口打不开？使用连接码</summary><label>在<a target="_blank" rel="noreferrer" class="link">本机窗口</a>复制连接码，然后粘贴到这里<input type="password" autocomplete="off" aria-label="本机连接码"></label><button type="button" class="btn light sm" data-code>用连接码继续</button></details><small>项目留在本页。连接成功后会继续刚才的操作。</small></div>';
  document.body.append(dialog);
  const find = (s) => dialog.querySelector(s),
    next = find("[data-next]"),
    fallback = find("details");
  const status = (s) => {
    find('[role="status"]').textContent = s;
  };
  return new Promise((resolve, reject) => {
    let done = false,
      popup,
      nonce,
      timer,
      waiting = false;
    const end = (caps, err) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      window.removeEventListener("message", message);
      if (popup && !popup.closed) popup.close();
      dialog.close();
      dialog.remove();
      if (err) reject(err);
      else resolve(caps);
    };
    function action(label, fn) {
      next.textContent = label;
      next.disabled = !fn;
      next.onclick = fn || null;
    }
    function recovery(e) {
      if (done) return;
      waiting = false;
      clearTimeout(timer);
      nonce = null;
      fallback.hidden = true;
      find("details a").removeAttribute("href");
      status(e.message);
      action("重新检查连接", check);
    }
    async function check() {
      action("正在检查…");
      status("正在检查这台电脑上的 Framefield 制作机…");
      fallback.hidden = true;
      try {
        await probeCompanion();
        if (done) return;
        if (localPage() || connectedEngine()) {
          try {
            return end(await engineLink());
          } catch (e) {
            if (localPage() || e.status !== 401) throw e;
          }
        }
        status(
          "已找到本机制作机。首次使用需要在本机窗口确认，确认后会自动继续。",
        );
        fallback.hidden = false;
        find("details a").href = ENGINE + "/pair";
        action("打开本机授权窗口", pair);
      } catch (e) {
        recovery(e);
      }
    }
    function pair() {
      nonce = crypto.randomUUID();
      const url = new URL("/pair", ENGINE);
      url.searchParams.set("to", location.origin);
      url.searchParams.set("nonce", nonce);
      popup = window.open(
        url.href,
        "framefield-pair",
        "popup,width=520,height=340",
      );
      if (!popup) {
        nonce = null;
        fallback.open = true;
        status(
          "浏览器没有打开授权窗口。允许此网站的弹窗后重试，或使用下方连接码。",
        );
        return;
      }
      clearTimeout(timer);
      status(
        "请在本机窗口点「允许连接并继续」。若已关闭窗口，可重新检查连接。",
      );
      action("重新检查连接", () => {
        nonce = null;
        clearTimeout(timer);
        if (popup && !popup.closed) popup.close();
        check();
      });
      timer = setTimeout(
        () =>
          recovery(Error("还没有收到本机确认。可重新检查，不必重新选择视频。")),
        75000,
      );
    }
    async function authorize(code) {
      if (done || waiting || !code) return;
      waiting = true;
      nonce = null;
      clearTimeout(timer);
      action("正在连接…");
      status("正在确认制作机状态…");
      try {
        end(await engineLink(code));
      } catch (e) {
        recovery(e);
      }
    }
    function message(e) {
      if (
        done ||
        !nonce ||
        e.origin !== ENGINE ||
        e.source !== popup ||
        e.data?.type !== "framefield-pair" ||
        e.data.nonce !== nonce ||
        typeof e.data.code !== "string" ||
        !e.data.code
      )
        return;
      void authorize(e.data.code);
    }
    find("[data-code]").onclick = () => {
      const input = find("input");
      const value = input.value.trim();
      input.value = "";
      if (value) void authorize(value);
      else status("请先粘贴本机连接码。");
    };
    const cancel = () =>
      end(null, new DOMException("已取消连接，项目已保留。", "AbortError"));
    find("[data-dismiss]").onclick = cancel;
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      cancel();
    });
    window.addEventListener("message", message);
    dialog.showModal();
    void check();
  });
}
