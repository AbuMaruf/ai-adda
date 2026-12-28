import { useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";

type Provider = { id: string; name: string; url: string; color: string; grad: string };
type DeskStatus = "duty" | "resting" | "sleeping";
type Account = {
  id: string; name: string; provider: string; category: string;
  note?: string; favorite?: boolean; lastUsed?: number; uses?: number;
  proxy?: string; timezone?: string;
  role?: string; status?: DeskStatus; task?: string; taskDate?: string; statusSince?: number;
  poolId?: string;
};
type ProxyParts = { scheme: "http" | "socks5"; username: string; password: string; host: string; port: number };
type ProxyPool = { id: string; name: string; proxy: ProxyParts; lastTest?: string; lastTestOk?: boolean; lastTestAt?: number };
function parseProxyLine(line: string): ProxyParts | null {
  const t = line.trim();
  if (!t) return null;
  try {
    const u = new URL(t);
    if (u.protocol !== "http:" && u.protocol !== "socks5:") return null;
    const port = Number(u.port);
    if (!u.hostname || !port || port < 1 || port > 65535) return null;
    return { scheme: u.protocol.slice(0, -1) as "http" | "socks5",
      username: decodeURIComponent(u.username), password: decodeURIComponent(u.password),
      host: u.hostname, port };
  } catch { /* try host:port:user:pass below */ }
  const parts = t.split(":");
  if (parts.length >= 4) {
    const port = Number(parts[1]);
    if (parts[0] && port >= 1 && port <= 65535)
      return { scheme: "http", host: parts[0], port, username: parts[2], password: parts.slice(3).join(":") };
  }
  return null;
}
const proxyUrlOf = (px: ProxyParts) =>
  `${px.scheme}://${px.username ? `${encodeURIComponent(px.username)}${px.password ? `:${encodeURIComponent(px.password)}` : ""}@` : ""}${px.host}:${px.port}`;
const maskedProxy = (px: ProxyParts) =>
  `${px.scheme}://${px.username ? `${px.username}:••••••@` : ""}${px.host}:${px.port}`;
type Template = { id: string; title: string; text: string };
type BoardEntry = { id: string; text: string; source: string; ts: number };
type ChainStep = { from: string; to: string; sent: string; answer: string; ts: number };
type Chain = { id: string; title: string; steps: ChainStep[]; ts: number };
const RELAY_STYLES: [string, string][] = [
  ["review", "নিচের উত্তরটা আরেকটা AI দিয়েছে। যাচাই করে ভুল/দুর্বল জায়গাগুলো ধরো, তারপর আরও ভালো করে লিখে দাও:\n\n"],
  ["improve", "নিচের লেখাটা আরও ভালো, পরিষ্কার আর কার্যকর করে সাজিয়ে দাও:\n\n"],
  ["summarize", "নিচের লেখাটার সারাংশ দাও, মূল point-গুলো bullet-এ:\n\n"],
  ["translate", "নিচের লেখাটা সহজ বাংলায় অনুবাদ করো:\n\n"],
  ["continue", "নিচের লেখাটা থেকে এগিয়ে যাও, পরের অংশটা লেখো:\n\n"],
  ["raw", ""],
];

const PROVIDERS: Provider[] = [
  { id: "muse", name: "Muse", url: "https://muse.ai", color: "#7c3aed", grad: "linear-gradient(135deg,#7c3aed,#c026d3)" },
  { id: "chatgpt", name: "ChatGPT", url: "https://chatgpt.com", color: "#10a37f", grad: "linear-gradient(135deg,#10a37f,#065f46)" },
  { id: "claude", name: "Claude", url: "https://claude.ai", color: "#d97757", grad: "linear-gradient(135deg,#e08a63,#b45309)" },
  { id: "gemini", name: "Gemini", url: "https://gemini.google.com", color: "#4285f4", grad: "linear-gradient(135deg,#4285f4,#9333ea)" },
  { id: "deepseek", name: "DeepSeek", url: "https://chat.deepseek.com", color: "#4d6bfe", grad: "linear-gradient(135deg,#4d6bfe,#1e3a8a)" },
  { id: "grok", name: "Grok", url: "https://grok.com", color: "#374151", grad: "linear-gradient(135deg,#4b5563,#030712)" },
  { id: "manus", name: "Manus", url: "https://manus.im", color: "#f59e0b", grad: "linear-gradient(135deg,#f59e0b,#b45309)" },
  { id: "perplexity", name: "Perplexity", url: "https://www.perplexity.ai", color: "#20808d", grad: "linear-gradient(135deg,#22d3ee,#155e75)" },
];
const CATEGORIES = ["Work", "Video", "Personal", "Research", "Creator", "Other"];
const ROLES = ["Chief Assistant", "Video Editor", "Graphics Intern", "Researcher", "Copywriter", "Marketing Assistant", "Developer", "Personal Assistant"];
const STATUS_META: Record<DeskStatus, { label: string; bn: string; icon: string }> = {
  duty: { label: "On duty", bn: "কাজে আছে", icon: "🟢" },
  resting: { label: "Resting", bn: "বিশ্রামে", icon: "🟡" },
  sleeping: { label: "Sleeping", bn: "ঘুমাচ্ছে", icon: "💤" },
};
const todayKey = () => new Date().toISOString().slice(0, 10);
const DEFAULT_TEMPLATES: Template[] = [
  { id: "t1", title: "বাংলায় সহজ করে বোঝাও", text: "নিচের বিষয়টা একদম সহজ বাংলায়, উদাহরণ দিয়ে বোঝাও:\n" },
  { id: "t2", title: "Ad copy — 5 angle", text: "এই product-এর জন্য 5টা আলাদা angle-এ emotional ad copy লেখো, প্রতিটা 2-3 লাইন:\n" },
  { id: "t3", title: "সারাংশ + action", text: "নিচের লেখাটার সারাংশ দাও, তারপর করণীয় কাজগুলো bullet-এ সাজাও:\n" },
  { id: "t4", title: "ভুল ধরে ঠিক করো", text: "নিচের লেখাটা যাচাই করে ভুলগুলো ধরে, ঠিক করে আবার লিখে দাও:\n" },
];
const LS = { pools: "aiadda.pools.v1", accounts: "aiadda.accounts.v1", pin: "aiadda.pinHash.v1", theme: "aiadda.theme", templates: "aiadda.templates.v1", board: "aiadda.board.v1", chains: "aiadda.chains.v1", debate: "aiadda.debate.v1" };
const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
const isTauri = () => "__TAURI_INTERNALS__" in window;
async function sha256(t: string) {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
function load<T>(k: string, d: T): T { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } }

export default function App() {
  const [accounts, setAccounts] = useState<Account[]>(() => load(LS.accounts, []));
  const [pools, setPools] = useState<ProxyPool[]>(() => load(LS.pools, []));
  const [poolForm, setPoolForm] = useState({ name: "", line: "" });
  const [poolMsg, setPoolMsg] = useState<Record<string, string>>({});
  const [testingPool, setTestingPool] = useState("");
  const [templates, setTemplates] = useState<Template[]>(() => load(LS.templates, DEFAULT_TEMPLATES));
  const [theme, setTheme] = useState(() => localStorage.getItem(LS.theme) || "auto");
  const [tab, setTab] = useState<"office" | "accounts" | "proxies" | "relay" | "broadcast" | "templates" | "settings">("office");
  const [filter, setFilter] = useState("All");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [prompt, setPrompt] = useState("");
  const [msg, setMsg] = useState("");
  const [form, setForm] = useState({ name: "", provider: "muse", category: "Work", note: "", proxy: "", timezone: "", role: "Chief Assistant", poolId: "" });
  const [officeFilter, setOfficeFilter] = useState("All");
  const [deskId, setDeskId] = useState("");
  const [taskInput, setTaskInput] = useState("");
  const [nowTick, setNowTick] = useState(Date.now());
  const [locked, setLocked] = useState(() => !!localStorage.getItem(LS.pin));
  const [pinInput, setPinInput] = useState("");
  const [newPin, setNewPin] = useState("");
  const [tplForm, setTplForm] = useState({ title: "", text: "" });
  const searchRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [board, setBoard] = useState<BoardEntry[]>(() => load(LS.board, []));
  const [chains, setChains] = useState<Chain[]>(() => load(LS.chains, []));
  const [debate, setDebate] = useState<{ q: string; answers: Record<string, string> }>(() => load(LS.debate, { q: "", answers: {} }));
  const [relay, setRelay] = useState({ from: "", to: "", style: "review", text: "", answer: "", chainId: "" });
  const [askQ, setAskQ] = useState("");
  const [askAnswers, setAskAnswers] = useState<Record<string, string>>({});
  const [boardForm, setBoardForm] = useState({ text: "", source: "আমি", target: "" });

  useEffect(() => { localStorage.setItem(LS.accounts, JSON.stringify(accounts)); }, [accounts]);
  useEffect(() => { localStorage.setItem(LS.pools, JSON.stringify(pools)); }, [pools]);
  useEffect(() => { localStorage.setItem(LS.templates, JSON.stringify(templates)); }, [templates]);
  useEffect(() => { localStorage.setItem(LS.board, JSON.stringify(board)); }, [board]);
  useEffect(() => { localStorage.setItem(LS.chains, JSON.stringify(chains)); }, [chains]);
  useEffect(() => { localStorage.setItem(LS.debate, JSON.stringify(debate)); }, [debate]);
  useEffect(() => {
    localStorage.setItem(LS.theme, theme);
    const dark = theme === "dark" || (theme === "auto" && matchMedia("(prefers-color-scheme: dark)").matches);
    document.documentElement.dataset.theme = dark ? "dark" : "light";
  }, [theme]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setTab("office"); setTimeout(() => searchRef.current?.focus(), 50); }
      if ((e.ctrlKey || e.metaKey) && e.key === "1") setTab("office");
      if ((e.ctrlKey || e.metaKey) && e.key === "2") setTab("broadcast");
      if ((e.ctrlKey || e.metaKey) && e.key === "3") setTab("templates");
      if ((e.ctrlKey || e.metaKey) && e.key === "4") setTab("relay");
      if ((e.ctrlKey || e.metaKey) && e.key === "5") setTab("accounts");
      if ((e.ctrlKey || e.metaKey) && e.key === "6") setTab("proxies");
    };
    addEventListener("keydown", h); return () => removeEventListener("keydown", h);
  }, []);

  // Idle desks: 30 min no activity -> Resting, 2 hours -> Sleeping (window closed to save memory).
  useEffect(() => {
    const check = () => {
      setNowTick(Date.now());
      setAccounts((prev) => prev.map((a) => {
        const st = a.status || "resting";
        const idle = Date.now() - Math.max(a.lastUsed || 0, a.statusSince || 0);
        if (st === "duty" && idle > 2 * 60 * 60 * 1000) { if (isTauri()) invoke("close_account", { id: a.id }).catch(() => {}); return { ...a, status: "sleeping" as DeskStatus, statusSince: Date.now() }; }
        if (st === "duty" && idle > 30 * 60 * 1000) return { ...a, status: "resting" as DeskStatus, statusSince: Date.now() };
        if (st === "resting" && idle > 2 * 60 * 60 * 1000) { if (isTauri()) invoke("close_account", { id: a.id }).catch(() => {}); return { ...a, status: "sleeping" as DeskStatus, statusSince: Date.now() }; }
        return a;
      }));
    };
    const t = setInterval(check, 60 * 1000);
    return () => clearInterval(t);
  }, []);

  const providerOf = (a: Account) => PROVIDERS.find((p) => p.id === a.provider) || PROVIDERS[0];
  const poolOf = (a: Account) => pools.find((pl) => pl.id === a.poolId);
  async function testProxyLine(line: string): Promise<string> {
    const px = parseProxyLine(line);
    if (!px) return "❌ Format ভুল — socks5://user:pass@host:port বা http://user:pass@host:port আকারে দাও।";
    if (!isTauri()) return "ℹ️ Format ঠিক আছে। আসল connect test app-এর ভেতরে (Windows/Android) চলবে, browser preview-তে নয়।";
    try { return await invoke<string>("test_proxy", { proxy: proxyUrlOf(px) }); }
    catch (e) { return String(e); }
  }
  async function addPool() {
    const px = parseProxyLine(poolForm.line);
    if (!poolForm.name.trim()) { setMsg("Pool-এর নাম দাও (যেমন: US Proxy 1)।"); return; }
    if (!px) { setMsg("❌ Proxy format ভুল — socks5://user:pass@host:port বা http://user:pass@host:port আকারে দাও।"); return; }
    const pool: ProxyPool = { id: uid(), name: poolForm.name.trim(), proxy: px };
    setPools((p) => [...p, pool]);
    setPoolForm({ name: "", line: "" });
    setMsg(`🌐 Pool "${pool.name}" তৈরি (${maskedProxy(px)}) — এবার account link করো আর Test চাপো।`);
    setTestingPool(pool.id);
    const r = await testProxyLine(proxyUrlOf(px));
    setPoolMsg((m) => ({ ...m, [pool.id]: r }));
    setPools((p) => p.map((x) => x.id === pool.id ? { ...x, lastTest: r, lastTestOk: r.startsWith("✅"), lastTestAt: Date.now() } : x));
    setTestingPool("");
  }
  async function runPoolTest(pool: ProxyPool) {
    setTestingPool(pool.id);
    const r = await testProxyLine(proxyUrlOf(pool.proxy));
    setPoolMsg((m) => ({ ...m, [pool.id]: r }));
    setPools((p) => p.map((x) => x.id === pool.id ? { ...x, lastTest: r, lastTestOk: r.startsWith("✅"), lastTestAt: Date.now() } : x));
    setTestingPool("");
  }
  const visible = useMemo(() => accounts
    .filter((a) => (filter === "All" || a.category === filter || a.provider === filter || (filter === "★" && a.favorite)) &&
      (a.name + a.provider + a.category + (a.note || "")).toLowerCase().includes(search.toLowerCase()))
    .sort((x, y) => Number(y.favorite || false) - Number(x.favorite || false) || (y.lastUsed || 0) - (x.lastUsed || 0)),
    [accounts, filter, search]);
  const recent = useMemo(() => [...accounts].filter((a) => a.lastUsed).sort((x, y) => (y.lastUsed || 0) - (x.lastUsed || 0)).slice(0, 5), [accounts]);

  async function openAccount(a: Account) {
    setAccounts((prev) => prev.map((x) => x.id === a.id ? { ...x, lastUsed: Date.now(), uses: (x.uses || 0) + 1, status: "duty" as DeskStatus, statusSince: Date.now() } : x));
    const url = providerOf(a).url;
    if (isTauri()) {
      const pool = poolOf(a);
      try { await invoke("open_account", { id: a.id, title: `${providerOf(a).name} — ${a.name} · AI Adda`, url, proxy: pool ? proxyUrlOf(pool.proxy) : null });
        if (pool) setMsg(`🌐 ${a.name} খুলছে "${pool.name}" proxy দিয়ে (${maskedProxy(pool.proxy)})। Window আগে থেকে খোলা থাকলে Sleep করে আবার খোলো, নাহলে পুরোনো connection-ই থাকবে।`);
        return; }
      catch (e) { setMsg(`খুলতে সমস্যা: ${e}`); }
    }
    window.open(url, "_blank");
  }
  function addAccount() {
    if (!form.name.trim()) { setMsg("Account-এর নাম দাও।"); return; }
    setAccounts((p) => [...p, { id: uid(), ...form, name: form.name.trim(), status: "resting" as DeskStatus, statusSince: Date.now(), task: "" }]);
    setForm({ ...form, name: "", note: "", proxy: "", timezone: "", poolId: "" });
    setMsg("Account যোগ হয়েছে। Open চাপলে provider-এর নিজের page-এ login করবে।");
  }
  const desk = accounts.find((a) => a.id === deskId);
  const officeTeam = accounts.filter((a) =>
    (officeFilter === "All" || a.category === officeFilter || (officeFilter === "Video" && a.category === "Creator")) &&
    (a.name + a.provider + a.category + (a.role || "") + (a.task || "")).toLowerCase().includes(search.toLowerCase()));
  const noticeNotes = accounts.filter((a) => a.task?.trim());
  const greeting = (() => { const h = new Date(nowTick).getHours();
    return h < 5 ? "রাত জেগে কাজ চলছে, বস 🌙" : h < 12 ? "সুপ্রভাত, বস ☀️" : h < 17 ? "শুভ দুপুর, বস 🌤️" : h < 20 ? "শুভ সন্ধ্যা, বস 🌇" : "শুভ রাত্রি, বস 🌙"; })();
  function patchAccount(id: string, patch: Partial<Account>) {
    setAccounts((p) => p.map((x) => x.id === id ? { ...x, ...patch } : x));
  }
  function setStatus(a: Account, status: DeskStatus) {
    patchAccount(a.id, { status, statusSince: Date.now(), ...(status === "duty" ? { lastUsed: Date.now() } : {}) });
    if (status === "sleeping" && isTauri()) invoke("close_account", { id: a.id }).catch(() => {});
    setMsg(status === "duty" ? `${a.name} জেগে উঠেছে — On duty 🟢` : status === "resting" ? `${a.name} বিশ্রামে গেল 🟡` : `${a.name} ঘুমিয়ে পড়লো 💤 Desk window বন্ধ করে memory বাঁচানো হলো।`);
  }
  function openDesk(a: Account) { setDeskId(a.id); setTaskInput(a.task || ""); if ((a.status || "resting") !== "duty") setStatus(a, "duty"); }
  function assignTask() {
    if (!desk) return;
    if (!taskInput.trim()) { setMsg("আগে task লেখো।"); return; }
    patchAccount(desk.id, { task: taskInput.trim(), taskDate: todayKey(), status: "duty", statusSince: Date.now(), lastUsed: Date.now() });
    setMsg(`📌 ${desk.name}-কে task দেওয়া হয়েছে — Notice Board-এ উঠেছে।`);
  }
  async function broadcast() {
    if (!prompt.trim()) { setMsg("আগে prompt লেখো।"); return; }
    const targets = accounts.filter((a) => selected.has(a.id));
    if (!targets.length) { setMsg("Account select করো (card-এর checkbox)।"); return; }
    await navigator.clipboard.writeText(prompt);
    setMsg(`Prompt copy হয়েছে — ${targets.length}টা account খুলছি, প্রতিটায় paste করে পাঠাও।`);
    for (const a of targets) await openAccount(a);
  }
  async function compare() {
    const targets = accounts.filter((a) => selected.has(a.id)).slice(0, 2);
    if (targets.length < 2) { setMsg("Compare-এর জন্য ২টা account select করো।"); return; }
    if (prompt.trim()) await navigator.clipboard.writeText(prompt);
    setMsg("২টা account পাশাপাশি খুলছি — prompt copy করা আছে, দুটোতেই paste করো।");
    for (const a of targets) await openAccount(a);
  }
  const accName = (id: string) => { const a = accounts.find((x) => x.id === id); return a ? `${providerOf(a).name} · ${a.name}` : id; };
  async function copyOpen(a: Account, text: string, note: string) {
    await navigator.clipboard.writeText(text);
    setMsg(note);
    await openAccount(a);
  }
  async function doRelay() {
    const to = accounts.find((a) => a.id === relay.to);
    if (!to) { setMsg("কোন account-এ পাঠাবে সেটা select করো।"); return; }
    if (!relay.text.trim()) { setMsg("পাঠানোর লেখাটা দাও (আগের account-এর উত্তর paste করো)।"); return; }
    const prefix = RELAY_STYLES.find(([k]) => k === relay.style)?.[1] || "";
    const sent = prefix + relay.text;
    const step: ChainStep = { from: relay.from ? accName(relay.from) : "আমি", to: accName(to.id), sent, answer: relay.answer, ts: Date.now() };
    if (relay.chainId) setChains((p) => p.map((c) => c.id === relay.chainId ? { ...c, steps: [...c.steps, step] } : c));
    else { const c: Chain = { id: uid(), title: relay.text.slice(0, 48), steps: [step], ts: Date.now() }; setChains((p) => [c, ...p]); setRelay({ ...relay, chainId: c.id }); }
    await copyOpen(to, sent, `Relay copy হয়েছে — ${accName(to.id)} খুলছি, paste করে পাঠাও। উত্তর পেলে নিচে paste করে chain-এ যোগ করো।`);
  }
  function saveRelayAnswer() {
    if (!relay.answer.trim()) { setMsg("উত্তরটা paste করো।"); return; }
    setChains((p) => p.map((c) => c.id === relay.chainId
      ? { ...c, steps: c.steps.map((st, i) => i === c.steps.length - 1 ? { ...st, answer: relay.answer } : st) } : c));
    setBoard((p) => [{ id: uid(), text: relay.answer, source: relay.to ? accName(relay.to) : "Relay", ts: Date.now() }, ...p]);
    setMsg("উত্তর chain + shared board-এ save হয়েছে। এবার এটাই পরের account-এ relay করতে পারো।");
  }
  function debateFollowup() {
    const parts = Object.entries(debate.answers).filter(([, v]) => v.trim())
      .map(([id, v]) => `--- ${accName(id)}-এর উত্তর ---\n${v}`).join("\n\n");
    return `একই প্রশ্নে কয়েকটা AI আলাদা উত্তর দিয়েছে। প্রশ্ন: ${debate.q}\n\n${parts}\n\nএবার তুমি বলো: (১) কোথায় কোথায় মতের অমিল আছে, (২) কোনটা বেশি সঠিক আর কেন, (৩) শেষে একটা চূড়ান্ত, সেরা উত্তর দাও।`;
  }
  function exportData() {
    // Backup v4: proxy pools WITHOUT passwords (re-enter after import); legacy proxy note stripped.
    const safeAccounts = accounts.map(({ proxy, ...rest }) => rest);
    const safePools = pools.map((pl) => ({ ...pl, proxy: { ...pl.proxy, password: "" } }));
    const blob = new Blob([JSON.stringify({ app: "AI Adda", version: 4, accounts: safeAccounts, pools: safePools, templates, board, chains }, null, 2)], { type: "application/json" });
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "ai-adda-backup.json"; a.click();
    setMsg("Backup download হয়েছে (account তালিকা + proxy pool-এর নাম/host — session বা কোনো password নয়; import-এর পর proxy password আবার দিতে হবে)।");
  }
  function importData(file: File) {
    file.text().then((t) => {
      try {
        const d = JSON.parse(t);
        if (Array.isArray(d.accounts)) setAccounts(d.accounts);
        if (Array.isArray(d.pools)) setPools(d.pools);
        if (Array.isArray(d.templates)) setTemplates(d.templates);
        if (Array.isArray(d.board)) setBoard(d.board);
        if (Array.isArray(d.chains)) setChains(d.chains);
        setMsg("Import হয়েছে।");
      } catch { setMsg("File-টা পড়া যায়নি — AI Adda backup file কিনা দেখো।"); }
    });
  }
  async function unlock() {
    if ((await sha256(pinInput)) === localStorage.getItem(LS.pin)) { setLocked(false); setPinInput(""); }
    else setMsg("ভুল PIN।");
  }

  if (locked) return (
    <main className="lock">
      <div className="logo big">◉</div>
      <h1>AI Adda</h1><p>সব AI, এক আড্ডায়</p>
      <input type="password" inputMode="numeric" placeholder="PIN দাও" value={pinInput} autoFocus
        onChange={(e) => setPinInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && unlock()} />
      <button className="primary" onClick={unlock}>Unlock</button>
      {msg && <p className="msg">{msg}</p>}
    </main>
  );

  return (
    <main>
      <header>
        <div className="logo">◉</div>
        <div className="grow">
          <h1>AI Adda</h1>
          <p>সব AI, এক আড্ডায় — session শুধু তোমার device-এ, কোনো server/telemetry নেই।</p>
        </div>
        <select value={theme} onChange={(e) => setTheme(e.target.value)} title="Theme">
          <option value="auto">🌗 Auto</option><option value="dark">🌙 Dark</option><option value="light">☀️ Light</option>
        </select>
      </header>

      <nav className="tabs">
        {([["office", "🏢 Office"], ["accounts", "👥 Accounts"], ["proxies", "🌐 Proxy Pools"], ["relay", "🔗 আড্ডা Relay"], ["broadcast", "📡 Broadcast"], ["templates", "📝 Templates"], ["settings", "⚙️ Settings"]] as const).map(([k, label]) => (
          <button key={k} className={tab === k ? "tab on" : "tab"} onClick={() => setTab(k)}>{label}</button>
        ))}
      </nav>
      {msg && <p className="msg">{msg}</p>}

            {tab === "office" && <div className="office">
        <aside className="boss-cabin">
          <div className="cabin-head">
            <div className="logo">👑</div>
            <div className="grow">
              <h2>Boss Cabin</h2>
              <small>{new Date(nowTick).toLocaleDateString("bn-BD", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</small>
              <small>{new Date(nowTick).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</small>
            </div>
          </div>
          <p className="greeting">{greeting}</p>
          <p><small>তোমার team: {accounts.length} জন · 🟢 {accounts.filter((a) => a.status === "duty").length} কাজে · 🟡 {accounts.filter((a) => (a.status || "resting") === "resting").length} বিশ্রামে · 💤 {accounts.filter((a) => a.status === "sleeping").length} ঘুমে</small></p>
          <input ref={searchRef} placeholder="🔍 Search team… (Ctrl+K)" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button className="primary hire" onClick={() => setTab("accounts")}>➕ Hire Employee — নতুন account</button>
          <div className="row">
            {["All", "Work", "Video", "Personal"].map((f) => (
              <button key={f} className={officeFilter === f ? "chip on" : "chip"} onClick={() => setOfficeFilter(f)}>{f}</button>
            ))}
          </div>
          <div className="team-list">
            {officeTeam.map((a, i) => (
              <button key={a.id} className={deskId === a.id ? "team-row on" : "team-row"} onClick={() => openDesk(a)}>
                <span className="badge sm" style={{ background: providerOf(a).grad }}>{a.name[0]?.toUpperCase()}</span>
                <span className="grow"><strong>{a.name}</strong>
                  <small>{a.role || "Team member"} · {providerOf(a).name}</small>
                  <small>{STATUS_META[a.status || "resting"].icon} {STATUS_META[a.status || "resting"].label}{a.task ? ` · 📌 ${a.task}` : " · No task yet"}{poolOf(a) ? ` · 🌐 ${poolOf(a)!.name}` : ""}</small>
                </span>
                <small>Ctrl+{i + 1}</small>
              </button>
            ))}
            {!officeTeam.length && <p><small>Team এখনো ফাঁকা — Hire Employee দিয়ে প্রথমজনকে নাও।</small></p>}
          </div>
        </aside>

        <section className="floor">
          <div className="floor-head">
            <h2>🏢 Office Floor</h2>
            <small>{accounts.filter((a) => a.status === "duty").length} জন কাজে — desk-এ click করলেই জেগে উঠবে</small>
          </div>

          <div className="notice-board">
            <h3>📌 Notice Board — আজকের কাজ</h3>
            <div className="notes">
              {noticeNotes.map((a, i) => (
                <button key={a.id} className={`note n${i % 4}`} onClick={() => openDesk(a)}>
                  <strong>{a.name}</strong>
                  <span>{a.task}</span>
                  <small>{a.taskDate === todayKey() ? "আজকের task" : a.taskDate || ""} · {STATUS_META[a.status || "resting"].label} — click করে desk-এ যাও</small>
                </button>
              ))}
              {!noticeNotes.length && <p className="note-empty">আজ কারো task নেই। Desk বেছে নিচে task assign করো — এখানে note উঠবে।</p>}
            </div>
          </div>

          <div className="desks">
            {officeTeam.map((a) => {
              const st = a.status || "resting";
              return (
                <article key={a.id} className={`desk ${st} ${deskId === a.id ? "selected" : ""}`} onClick={() => openDesk(a)}>
                  <div className="desk-top">
                    <span className="avatar" style={{ background: providerOf(a).grad }}>{a.name[0]?.toUpperCase()}
                      {st === "sleeping" && <em className="zzz">z z</em>}</span>
                    <span className={`status-pill ${st}`}>{STATUS_META[st].icon} {STATUS_META[st].label}</span>
                  </div>
                  <strong>{a.name}</strong>
                  <small>{a.role || "Team member"} · {providerOf(a).name} · {a.category}{poolOf(a) ? ` · 🌐 ${poolOf(a)!.name}` : ""}</small>
                  <div className="monitor"><span>{st === "sleeping" ? "💤 ঘুমাচ্ছে — click করে জাগাও" : st === "resting" ? "☕ বিশ্রামে আছে" : a.task ? `📌 ${a.task}` : "🖥️ কাজের জন্য তৈরি"}</span></div>
                  <small>{a.task ? `Task: ${a.task}` : "No task assigned yet"}</small>
                  <div className="row desk-actions">
                    <button className="primary" onClick={(e) => { e.stopPropagation(); openDesk(a); openAccount(a); }}>🪑 Desk খোলো</button>
                    {st !== "duty" && <button onClick={(e) => { e.stopPropagation(); setStatus(a, "duty"); }}>⏰ Wake</button>}
                    {st === "duty" && <button onClick={(e) => { e.stopPropagation(); setStatus(a, "resting"); }}>☕ Break</button>}
                  </div>
                </article>
              );
            })}
            {!officeTeam.length && <div className="empty">
              <div className="logo big">🏢</div>
              <p><strong>Office এখনো ফাঁকা!</strong></p>
              <p>Hire Employee দিয়ে প্রথম AI-কে desk দাও — role, status আর task সব এখান থেকে চলবে।</p>
            </div>}
          </div>

          {desk && <section className="card desk-view">
            <div className="row">
              <span className="badge" style={{ background: providerOf(desk).grad }}>{desk.name[0]?.toUpperCase()}</span>
              <div className="grow">
                <strong>{desk.name}-এর Desk</strong>
                <small>{desk.role || "Team member"} · {providerOf(desk).name} · {STATUS_META[desk.status || "resting"].icon} {STATUS_META[desk.status || "resting"].label} — {STATUS_META[desk.status || "resting"].bn}</small>
              </div>
              <button onClick={() => setDeskId("")}>✕</button>
            </div>
            <div className="row">
              <input list="role-list" placeholder="Role (যেমন: Video Editor)" value={desk.role || ""}
                onChange={(e) => patchAccount(desk.id, { role: e.target.value })} />
              <datalist id="role-list">{ROLES.map((r) => <option key={r} value={r} />)}</datalist>
              <select value={desk.category} onChange={(e) => patchAccount(desk.id, { category: e.target.value })}>
                {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </select>
              <select value={desk.poolId || ""} onChange={(e) => patchAccount(desk.id, { poolId: e.target.value || undefined })} title="Proxy pool">
                <option value="">🌐 Proxy নেই (direct)</option>
                {pools.map((pl) => <option key={pl.id} value={pl.id}>🌐 {pl.name}</option>)}
              </select>
            </div>
            <div className="row">
              <input className="grow-input" placeholder="আজকের task লেখো… (যেমন: Valentine ad copy বানাও)" value={taskInput}
                onChange={(e) => setTaskInput(e.target.value)} onKeyDown={(e) => e.key === "Enter" && assignTask()} />
              <button className="primary" onClick={assignTask}>📌 Assign Task</button>
            </div>
            {desk.task && <p><small>চলতি task: <strong>{desk.task}</strong>{desk.taskDate ? ` (${desk.taskDate})` : ""}</small></p>}
            <div className="row">
              <button className="primary" onClick={() => openAccount(desk)}>🪑 Desk-এ বসো (session খোলো)</button>
              <button onClick={() => { patchAccount(desk.id, { task: "", taskDate: "", status: "resting", statusSince: Date.now() }); setTaskInput(""); setMsg(`✅ ${desk.name}-এর task শেষ — বিশ্রামে গেল।`); }}>✅ Done</button>
              <button onClick={() => setStatus(desk, "resting")}>☕ Break / Rest</button>
              {(desk.status || "resting") !== "sleeping"
                ? <button onClick={() => setStatus(desk, "sleeping")}>💤 Sleep (window বন্ধ)</button>
                : <button onClick={() => setStatus(desk, "duty")}>⏰ Wake up</button>}
            </div>
            <small>Idle থাকলে ৩০ মিনিটে Resting, ২ ঘণ্টায় Sleeping হয়ে desk window বন্ধ হয়ে memory বাঁচে। এক click-এই আবার জাগে।</small>
          </section>}
        </section>
      </div>}

      {tab === "accounts" && <>
        <section className="card">
          <h2>➕ নতুন account</h2>
          <div className="row">
            <input placeholder="নাম (যেমন: Muse 1, কাজের ChatGPT)" value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <select value={form.provider} onChange={(e) => setForm({ ...form, provider: e.target.value })}>
              {PROVIDERS.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c}>{c}</option>)}
            </select>
            <button className="primary" onClick={addAccount}>যোগ করো</button>
          </div>
          <div className="row">
            <input list="role-list" placeholder="Office role (যেমন: Chief Assistant)" value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value })} />
            <datalist id="role-list">{ROLES.map((r) => <option key={r} value={r} />)}</datalist>
            <input placeholder="Note (ঐচ্ছিক — কোন কাজে ব্যবহার করো)" value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })} />
            <select value={form.poolId} onChange={(e) => setForm({ ...form, poolId: e.target.value })} title="Proxy pool">
              <option value="">🌐 Proxy নেই (direct)</option>
              {pools.map((pl) => <option key={pl.id} value={pl.id}>🌐 {pl.name}</option>)}
            </select>
            <input placeholder="Timezone (ঐচ্ছিক)" value={form.timezone}
              onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
          </div>
          <small>Login হবে provider-এর নিজের page-এ — এই app password দেখে না। যত খুশি account, কোনো limit নেই।</small>
        </section>

        {!!recent.length && <div className="row"><strong>🕘 Recent:</strong>
          {recent.map((a) => <button key={a.id} className="chip" onClick={() => openAccount(a)}>{providerOf(a).name} · {a.name}</button>)}
        </div>}

        <div className="row">
          <input ref={searchRef} placeholder="🔍 খুঁজো… (Ctrl+K)" value={search} onChange={(e) => setSearch(e.target.value)} />
          {["All", "★", ...CATEGORIES, ...PROVIDERS.map((p) => p.id)].map((f) => (
            <button key={f} className={filter === f ? "chip on" : "chip"} onClick={() => setFilter(f)}>
              {PROVIDERS.find((p) => p.id === f)?.name || f}
            </button>
          ))}
        </div>

        <section className="grid">
          {visible.map((a) => (
            <article key={a.id} className="account">
              <div className="badge" style={{ background: providerOf(a).grad }}>{providerOf(a).name[0]}</div>
              <div className="grow">
                <strong>{a.name}</strong>
                <small>{providerOf(a).name} · {a.category}{a.uses ? ` · ${a.uses} বার খোলা` : ""}</small>
                {a.note && <small>📝 {a.note}</small>}
                {poolOf(a) && <small>🌐 {poolOf(a)!.name} · {maskedProxy(poolOf(a)!.proxy)}</small>}
              </div>
              <button className="icon" title="Favorite" onClick={() =>
                setAccounts((p) => p.map((x) => x.id === a.id ? { ...x, favorite: !x.favorite } : x))}>
                {a.favorite ? "★" : "☆"}</button>
              <label title="Broadcast/compare-এর জন্য select">
                <input type="checkbox" checked={selected.has(a.id)} onChange={(e) => {
                  const s = new Set(selected); e.target.checked ? s.add(a.id) : s.delete(a.id); setSelected(s);
                }} /></label>
              <button className="primary" onClick={() => openAccount(a)}>Open</button>
              <button className="icon danger" title="মুছে ফেলো" onClick={() => {
                if (confirm(`"${a.name}" মুছে ফেলবে?`)) setAccounts((p) => p.filter((x) => x.id !== a.id));
              }}>🗑</button>
            </article>
          ))}
          {!visible.length && <div className="empty">
            <div className="logo big">◉</div>
            <p><strong>আড্ডা এখনো ফাঁকা!</strong></p>
            <p>উপরে থেকে প্রথম account যোগ করো — Muse, ChatGPT, Claude, Gemini… যত খুশি।</p>
          </div>}
        </section>
      </>}

      {tab === "proxies" && <>
        <section className="card">
          <h2>🌐 নতুন Proxy Pool</h2>
          <p><small>একটা paid proxy কিনে অনেক account-এ share করো — যেমন ৭টা Muse account এক US proxy-তে। Pool বানিয়ে account link করলেই ওই account-এর window ওই proxy দিয়ে খুলবে (Windows)।</small></p>
          <div className="row">
            <input placeholder="Pool-এর নাম (যেমন: US Proxy 1)" value={poolForm.name}
              onChange={(e) => setPoolForm({ ...poolForm, name: e.target.value })} />
          </div>
          <div className="row">
            <input className="grow-input" placeholder="socks5://user:pass@host:port  অথবা  http://user:pass@host:port"
              value={poolForm.line} onChange={(e) => setPoolForm({ ...poolForm, line: e.target.value })} />
            <button onClick={async () => setMsg(await testProxyLine(poolForm.line))}>🧪 আগে Test করো</button>
            <button className="primary" onClick={addPool}>Pool তৈরি করো</button>
          </div>
          {poolForm.line.trim() && (() => { const px = parseProxyLine(poolForm.line);
            return <p><small>{px ? `✅ Format ঠিক: ${maskedProxy(px)}` : "❌ Format বুঝতে পারছি না — socks5://user:pass@host:port আকারে দাও।"}</small></p>; })()}
          <p><small>⚠️ <strong>Error 407</strong> মানে proxy username/password ভুল বা মেয়াদ শেষ — provider-এর dashboard থেকে সঠিক login কপি করো। Proxy password শুধু তোমার device-এ থাকে, backup-এ যায় না, কাউকে share করো না — share করলে অন্যরা তোমার paid proxy ব্যবহার করবে।</small></p>
        </section>

        {pools.map((pool) => {
          const linked = accounts.filter((a) => a.poolId === pool.id);
          return (
          <section key={pool.id} className="card pool-card">
            <div className="row">
              <span className="badge" style={{ background: "linear-gradient(135deg,#0ea5e9,#2563eb)" }}>🌐</span>
              <div className="grow">
                <strong>{pool.name}</strong>
                <small>{maskedProxy(pool.proxy)} · {linked.length}টা account linked</small>
                {pool.lastTest && <small>{pool.lastTestOk ? "🟢" : "🔴"} শেষ test: {pool.lastTest}</small>}
              </div>
              <button onClick={() => runPoolTest(pool)} disabled={testingPool === pool.id}>
                {testingPool === pool.id ? "⏳ Test হচ্ছে…" : "🧪 Test"}</button>
              <button className="icon danger" title="Pool মুছো" onClick={() => {
                if (!confirm(`"${pool.name}" pool মুছে ফেলবে? Linked account-গুলো direct হয়ে যাবে।`)) return;
                setAccounts((p) => p.map((a) => a.poolId === pool.id ? { ...a, poolId: undefined } : a));
                setPools((p) => p.filter((x) => x.id !== pool.id));
              }}>🗑</button>
            </div>
            {poolMsg[pool.id] && <p className="msg">{poolMsg[pool.id]}</p>}
            <div className="row">
              <input className="grow-input" placeholder="Proxy বদলাতে নতুন line paste করো (password import-এর পর খালি থাকলে এখানে দাও)"
                id={`pool-line-${pool.id}`} />
              <button onClick={() => {
                const el = document.getElementById(`pool-line-${pool.id}`) as HTMLInputElement;
                const px = parseProxyLine(el.value);
                if (!px) { setMsg("❌ Format ভুল — socks5://user:pass@host:port আকারে দাও।"); return; }
                setPools((p) => p.map((x) => x.id === pool.id ? { ...x, proxy: px } : x));
                el.value = ""; setMsg(`🌐 "${pool.name}" update হয়েছে: ${maskedProxy(px)}`);
              }}>Update</button>
            </div>
            <div className="row">
              <strong>Account link করো:</strong>
              <button className="chip" onClick={() => setAccounts((p) => p.map((a) => ({ ...a, poolId: pool.id })))}>সবাইকে link করো</button>
              <button className="chip" onClick={() => setAccounts((p) => p.map((a) => a.poolId === pool.id ? { ...a, poolId: undefined } : a))}>সব unlink</button>
            </div>
            <div className="pool-accounts">
              {accounts.map((a) => (
                <label key={a.id} className={a.poolId === pool.id ? "pool-acct on" : "pool-acct"}>
                  <input type="checkbox" checked={a.poolId === pool.id}
                    onChange={(e) => patchAccount(a.id, { poolId: e.target.checked ? pool.id : undefined })} />
                  <span className="badge sm" style={{ background: providerOf(a).grad }}>{a.name[0]?.toUpperCase()}</span>
                  <span className="grow"><strong>{a.name}</strong>
                    <small>{providerOf(a).name}{a.poolId && a.poolId !== pool.id ? ` · এখন 🌐 ${pools.find((x) => x.id === a.poolId)?.name}` : ""}</small></span>
                </label>
              ))}
              {!accounts.length && <p><small>আগে Accounts tab থেকে account যোগ করো।</small></p>}
            </div>
          </section>); })}
        {!pools.length && <div className="empty">
          <div className="logo big">🌐</div>
          <p><strong>কোনো proxy pool নেই!</strong></p>
          <p>উপরে pool বানাও — এক proxy-তে যত খুশি account link করা যাবে।</p>
        </div>}
        <section className="card">
          <h2>ℹ️ Proxy কীভাবে কাজ করে — সৎ সীমাবদ্ধতা</h2>
          <p><small><strong>Windows:</strong> linked account-এর window ওই proxy দিয়ে খোলে। তবে WebView2 proxy password নেয় না — শুধু host:port পায়, তাই password-ওয়ালা proxy হলে window-তে login prompt আসতে পারে বা 407 দেখাতে পারে; তখন username/password হাতে দাও, অথবা provider-এর IP-whitelist (নিজের IP allow) ব্যবহার করো। Window আগে থেকে খোলা থাকলে proxy বদলাতে Sleep করে আবার খোলো।</small></p>
          <p><small><strong>Android:</strong> pool assignment save থাকে, কিন্তু Android WebView-তে per-window proxy-র API নেই বলে phone-এ proxy এখনো প্রয়োগ হয় না — সেখানে direct connection চলবে।</small></p>
          <p><small>Test button আসলেই proxy-তে connect করে যাচাই করে (HTTP CONNECT / SOCKS5 login)। Password শুধু এই device-এ, UI-তে masked, backup export-এ থাকে না।</small></p>
        </section>
      </>}

      {tab === "relay" && <>
        <section className="card">
          <h2>🔗 Account → Account Relay</h2>
          <p><small>এক account-এর উত্তর আরেক account-কে দাও — যাচাই, উন্নত, অনুবাদ বা এগিয়ে নিতে। App লেখাটা copy করে পরের account খুলে দেবে, তুমি paste করে পাঠাবে। এভাবেই A → B → C chain তৈরি হয়।</small></p>
          <div className="row">
            <select value={relay.from} onChange={(e) => setRelay({ ...relay, from: e.target.value })}>
              <option value="">কার উত্তর? (ঐচ্ছিক)</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{accName(a.id)}</option>)}
            </select>
            <span>➡️</span>
            <select value={relay.to} onChange={(e) => setRelay({ ...relay, to: e.target.value })}>
              <option value="">কাকে পাঠাবে?</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{accName(a.id)}</option>)}
            </select>
            <select value={relay.style} onChange={(e) => setRelay({ ...relay, style: e.target.value })}>
              <option value="review">যাচাই + ঠিক করো</option><option value="improve">আরও ভালো করো</option>
              <option value="summarize">সারাংশ</option><option value="translate">বাংলায় অনুবাদ</option>
              <option value="continue">এগিয়ে যাও</option><option value="raw">হুবহু পাঠাও</option>
            </select>
            <select value={relay.chainId} onChange={(e) => setRelay({ ...relay, chainId: e.target.value })}>
              <option value="">নতুন chain</option>
              {chains.map((c) => <option key={c.id} value={c.id}>Chain: {c.title}…</option>)}
            </select>
          </div>
          <textarea rows={4} placeholder="আগের account-এর উত্তর / লেখাটা এখানে paste করো…" value={relay.text}
            onChange={(e) => setRelay({ ...relay, text: e.target.value })} />
          <div className="row"><button className="primary" onClick={doRelay}>Copy করে পরের account খোলো ➡️</button></div>
          <textarea rows={3} placeholder="পরের account-এর উত্তর পেলে এখানে paste করো…" value={relay.answer}
            onChange={(e) => setRelay({ ...relay, answer: e.target.value })} />
          <div className="row">
            <button onClick={saveRelayAnswer}>💾 উত্তর chain + board-এ save করো</button>
            <button onClick={() => setRelay({ ...relay, from: relay.to, to: "", text: relay.answer, answer: "" })}>🔁 এই উত্তরটাই পরের ধাপে নাও</button>
          </div>
          {!!chains.length && <div>
            <h3>⛓️ Chain history</h3>
            {chains.slice(0, 8).map((c) => (
              <details key={c.id} className="chain">
                <summary>{c.steps.map((st) => st.from).join(" → ")} → {c.steps[c.steps.length - 1]?.to} · {c.steps.length} ধাপ · {new Date(c.ts).toLocaleString()}</summary>
                {c.steps.map((st, i) => <div key={i} className="step">
                  <strong>{st.from} ➡️ {st.to}</strong>
                  <small className="pre">{st.sent.slice(0, 400)}{st.sent.length > 400 ? "…" : ""}</small>
                  {st.answer && <small className="pre">↩️ {st.answer.slice(0, 400)}{st.answer.length > 400 ? "…" : ""}</small>}
                </div>)}
                <button className="icon danger" onClick={() => setChains((p) => p.filter((x) => x.id !== c.id))}>🗑 chain মুছো</button>
              </details>
            ))}
          </div>}
        </section>

        <section className="card">
          <h2>🙋 Ask-all + Compare board</h2>
          <p><small>Accounts tab-এ checkbox দিয়ে account select করো (এখন {selected.size}টা)। একে একে খুলে প্রশ্নটা paste করো, উত্তরগুলো এখানে paste করলেই পাশাপাশি compare board তৈরি।</small></p>
          <textarea rows={3} placeholder="সবার জন্য একই প্রশ্ন…" value={askQ} onChange={(e) => setAskQ(e.target.value)} />
          <div className="grid">
            {accounts.filter((a) => selected.has(a.id)).map((a) => (
              <article key={a.id} className="account col">
                <strong>{accName(a.id)}</strong>
                <button className="primary" onClick={() => askQ.trim()
                  ? copyOpen(a, askQ, `প্রশ্ন copy হয়েছে — ${accName(a.id)} খুলছি, paste করে পাঠাও।`)
                  : setMsg("আগে প্রশ্নটা লেখো।")}>প্রশ্ন copy করে খোলো</button>
                <textarea rows={5} placeholder="এই account-এর উত্তর paste করো…"
                  value={askAnswers[a.id] || ""} onChange={(e) => setAskAnswers({ ...askAnswers, [a.id]: e.target.value })} />
                <button onClick={() => { if (askAnswers[a.id]?.trim()) { setBoard((p) => [{ id: uid(), text: askAnswers[a.id], source: accName(a.id), ts: Date.now() }, ...p]); setMsg("Board-এ save হয়েছে।"); } }}>📌 Board-এ রাখো</button>
              </article>
            ))}
          </div>
          {!selected.size && <p><small>কোনো account select করা নেই — Accounts tab থেকে checkbox দাও।</small></p>}
        </section>

        <section className="card">
          <h2>⚖️ Debate / Roundtable</h2>
          <p><small>একই প্রশ্নে select করা account-গুলোর উত্তর নাও, তারপর অমিলসহ follow-up prompt বানিয়ে আবার প্রত্যেককে পাঠাও — AI-রা একে অপরের উত্তর বিচার করবে।</small></p>
          <textarea rows={2} placeholder="Debate-এর প্রশ্ন…" value={debate.q}
            onChange={(e) => setDebate({ ...debate, q: e.target.value })} />
          <div className="grid">
            {accounts.filter((a) => selected.has(a.id)).map((a) => (
              <article key={a.id} className="account col">
                <strong>{accName(a.id)}</strong>
                <button onClick={() => debate.q.trim()
                  ? copyOpen(a, debate.q, `প্রশ্ন copy হয়েছে — ${accName(a.id)} খুলছি।`)
                  : setMsg("আগে প্রশ্নটা লেখো।")}>প্রশ্ন পাঠাও</button>
                <textarea rows={4} placeholder="উত্তর paste করো…" value={debate.answers[a.id] || ""}
                  onChange={(e) => setDebate({ ...debate, answers: { ...debate.answers, [a.id]: e.target.value } })} />
                <button className="primary" onClick={() => copyOpen(a, debateFollowup(), `Debate follow-up copy হয়েছে — ${accName(a.id)} খুলছি, paste করে পাঠাও।`)}>
                  🔁 অমিলসহ follow-up পাঠাও</button>
              </article>
            ))}
          </div>
          <div className="row">
            <button onClick={async () => { await navigator.clipboard.writeText(debateFollowup()); setMsg("Debate follow-up prompt copy হয়েছে।"); }}>📋 Follow-up prompt copy করো</button>
          </div>
        </section>

        <section className="card">
          <h2>📌 Shared board — সবার জন্য এক জায়গা</h2>
          <p><small>যেকোনো account-এর উত্তর/note এখানে রাখো, source tag সহ। যেকোনো সময় অন্য account-এ পাঠাতে পারো। সবকিছু শুধু তোমার device-এ।</small></p>
          <textarea rows={3} placeholder="Note / উত্তর লেখো বা paste করো…" value={boardForm.text}
            onChange={(e) => setBoardForm({ ...boardForm, text: e.target.value })} />
          <div className="row">
            <select value={boardForm.source} onChange={(e) => setBoardForm({ ...boardForm, source: e.target.value })}>
              <option value="আমি">Source: আমি</option>
              {accounts.map((a) => <option key={a.id} value={accName(a.id)}>Source: {accName(a.id)}</option>)}
            </select>
            <button className="primary" onClick={() => {
              if (!boardForm.text.trim()) { setMsg("লেখাটা দাও।"); return; }
              setBoard((p) => [{ id: uid(), text: boardForm.text, source: boardForm.source, ts: Date.now() }, ...p]);
              setBoardForm({ ...boardForm, text: "" }); setMsg("Board-এ যোগ হয়েছে।");
            }}>📌 Board-এ রাখো</button>
          </div>
          <div className="grid">
            {board.map((b) => (
              <article key={b.id} className="account col">
                <small>📌 {b.source} · {new Date(b.ts).toLocaleString()}</small>
                <small className="pre">{b.text.slice(0, 600)}{b.text.length > 600 ? "…" : ""}</small>
                <div className="row">
                  <button onClick={async () => { await navigator.clipboard.writeText(b.text); setMsg("Copy হয়েছে।"); }}>📋 Copy</button>
                  <select defaultValue="" onChange={(e) => {
                    const a = accounts.find((x) => x.id === e.target.value);
                    if (a) copyOpen(a, b.text, `Board-এর লেখা copy হয়েছে — ${accName(a.id)} খুলছি, paste করো।`);
                  }}>
                    <option value="">কোনো account-এ পাঠাও…</option>
                    {accounts.map((a) => <option key={a.id} value={a.id}>{accName(a.id)}</option>)}
                  </select>
                  <button className="icon danger" onClick={() => setBoard((p) => p.filter((x) => x.id !== b.id))}>🗑</button>
                </div>
              </article>
            ))}
          </div>
          {!board.length && <p><small>Board এখনো ফাঁকা।</small></p>}
        </section>
      </>}

      {tab === "broadcast" && <section className="card">
        <h2>📡 Broadcast / Compare</h2>
        <p><small>Accounts tab-এ checkbox দিয়ে account select করো (এখন {selected.size}টা select করা)। Prompt copy হয়ে account-গুলো খুলবে — প্রতিটায় paste করে পাঠাও।</small></p>
        <textarea rows={5} placeholder="Prompt লেখো…" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
        <div className="row">
          <button className="primary" onClick={broadcast}>সব select করা account-এ পাঠাও</button>
          <button onClick={compare}>⚖️ ২টা account compare করো</button>
          <select defaultValue="" onChange={(e) => { const t = templates.find((x) => x.id === e.target.value); if (t) setPrompt(t.text); }}>
            <option value="">Template থেকে নাও…</option>
            {templates.map((t) => <option key={t.id} value={t.id}>{t.title}</option>)}
          </select>
        </div>
      </section>}

      {tab === "templates" && <>
        <section className="card">
          <h2>➕ নতুন template</h2>
          <div className="row">
            <input placeholder="Template-এর নাম" value={tplForm.title} onChange={(e) => setTplForm({ ...tplForm, title: e.target.value })} />
          </div>
          <textarea rows={3} placeholder="Prompt-এর লেখা…" value={tplForm.text} onChange={(e) => setTplForm({ ...tplForm, text: e.target.value })} />
          <button className="primary" onClick={() => {
            if (!tplForm.title.trim() || !tplForm.text.trim()) { setMsg("নাম আর লেখা দুটোই দাও।"); return; }
            setTemplates((p) => [...p, { id: uid(), ...tplForm }]); setTplForm({ title: "", text: "" }); setMsg("Template যোগ হয়েছে।");
          }}>যোগ করো</button>
        </section>
        <section className="grid">
          {templates.map((t) => (
            <article key={t.id} className="account col">
              <strong>{t.title}</strong><small className="pre">{t.text}</small>
              <div className="row">
                <button className="primary" onClick={() => { setPrompt(t.text); setTab("broadcast"); }}>ব্যবহার করো</button>
                <button className="icon danger" onClick={() => setTemplates((p) => p.filter((x) => x.id !== t.id))}>🗑</button>
              </div>
            </article>
          ))}
        </section>
      </>}

      {tab === "settings" && <>
        <section className="card">
          <h2>🔐 PIN lock</h2>
          <div className="row">
            <input type="password" inputMode="numeric" placeholder="নতুন PIN (কমপক্ষে ৪ সংখ্যা)" value={newPin}
              onChange={(e) => setNewPin(e.target.value)} />
            <button onClick={async () => {
              if (newPin.length < 4) { setMsg("PIN কমপক্ষে ৪ সংখ্যার হতে হবে।"); return; }
              localStorage.setItem(LS.pin, await sha256(newPin)); setNewPin(""); setMsg("PIN set হয়েছে।");
            }}>PIN set করো</button>
            <button onClick={() => { localStorage.removeItem(LS.pin); setMsg("PIN সরানো হয়েছে।"); }}>PIN সরাও</button>
          </div>
        </section>
        <section className="card">
          <h2>💾 Backup / Restore</h2>
          <p><small>শুধু account-এর তালিকা, note, template আর proxy pool-এর নাম/host — login session বা কোনো password (proxy password-ও) কখনো export হয় না। Import-এর পর proxy password আবার দিতে হবে।</small></p>
          <div className="row">
            <button className="primary" onClick={exportData}>Backup download</button>
            <button onClick={() => fileRef.current?.click()}>Backup import</button>
            <input ref={fileRef} type="file" accept="application/json" hidden
              onChange={(e) => e.target.files?.[0] && importData(e.target.files[0])} />
          </div>
        </section>
        <section className="card">
          <h2>⌨️ Keyboard shortcuts (desktop)</h2>
          <p><small>Ctrl+K team খোঁজা · Ctrl+1 Office · Ctrl+2 Broadcast · Ctrl+3 Templates · Ctrl+4 আড্ডা Relay · Ctrl+5 Accounts · Ctrl+6 Proxy Pools</small></p>
          <h2>📊 ব্যবহার</h2>
          <p><small>মোট account {accounts.length}টা · মোট খোলা হয়েছে {accounts.reduce((s, a) => s + (a.uses || 0), 0)} বার</small></p>
        </section>
      </>}
    </main>
  );
}
