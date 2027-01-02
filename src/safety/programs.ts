// Which programs pure-computer may look at or act on. The user's list decides, within limits that no list can lift.
import { win32 } from "node:path";
import type { WindowInfo } from "../hand/protocol.js";

/** What the user chose for a program. A program that is not in the list may not be touched. */
export const LEVELS = ["look", "act", "never"] as const;
export type Level = (typeof LEVELS)[number];

/** The user's list: full path of the program in lower case, and its level. */
export type Permissions = ReadonlyMap<string, Level>;

/** The settings file has a name of its own, so that a window that shows it can be told by its text. */
export const SETTINGS_FILE = "pure-computer-programs.json";

const words = (text: string) => new Set(text.trim().split(/\s+/));

const REFUSED: readonly { why: string; names: ReadonlySet<string> }[] = [
  {
    why: "a terminal or shell",
    names: words(`cmd powershell powershell_ise pwsh windowsterminal windowsterminalpreview wt openconsole conhost mintty bash sh zsh wsl
      wslhost ubuntu debian git-bash git-cmd alacritty wezterm-gui wezterm hyper tabby putty kitty conemu conemu64 cmder mobaxterm warp
      termius securecrt xshell fluentterminal.app rio ghostty`),
  },
  {
    why: "a password manager",
    names: words(`1password bitwarden keepass keepassxc dashlane lastpass nordpass protonpass enpass roboform keeperpasswordmanager
      passwordsafe pwsafe stickypassword buttercup authy`),
  },
  {
    why: "a security or sign-in dialog",
    names: words(`consent credentialuibroker logonui lockapp sechealthui securityhealthsystray securityhealthhost securityhealthservice
      microsoft.aad.brokerplugin useraccountcontrolsettings credwiz lsass winlogon`),
  },
  {
    why: "an agent app",
    names: words(`claude codex chatgpt cursor windsurf antigravity copilot opencode kiro trae goose crommacode pure pure-studio purestudio`),
  },
];

const BROWSERS = words(`chrome msedge firefox brave opera vivaldi arc chromium iexplore comet dia zen waterfox librewolf palemoon thorium
  360se 360chrome 360chromex qqbrowser sogouexplorer maxthon ucbrowser yandex browser ego ego-lite floorp`);

/** What stays closed in a program that may be used for other things, by what it is. */
const LIMITED: readonly { level: "look" | "click"; why: string; names: ReadonlySet<string> }[] = [
  { level: "look", why: "browsers can only be looked at; use a browser tool to act on web pages", names: BROWSERS },
  {
    level: "look",
    why: "programs for trading, banking and wallets can only be looked at",
    names: words(`metatrader metatrader4 metatrader5 terminal terminal64 tws thinkorswim tradingview ninjatrader ctrader mt4 mt5 binance okx
      bybit bitget kraken-desktop coinbase ledger-live ledger-wallet trezor-suite exodus electrum atomic-wallet wasabi bitcoin-qt sparrow
      alipay hexin xiadan dfcf mainfree tdxw tdxcef dzh dzh2 futunn futu ftnn moomoo tigertrade qmt xtminiqmt xtitclient wmbank
      personalbank`),
  },
  {
    level: "click",
    why: "a code editor: no typing and no keys, because its terminal runs what is typed",
    names: words(`code code---insiders code-insiders vscodium codium code-oss positron devenv zed eclipse idea idea64 pycharm pycharm64
      webstorm webstorm64 phpstorm phpstorm64 clion clion64 goland goland64 rider rider64 rubymine rubymine64 datagrip datagrip64
      dataspell dataspell64 rustrover rustrover64 aqua aqua64 fleet studio studio64`),
  },
];

/** Programs that can be used, but reach further than others. The user is told so when they allow them. */
const FAR_REACHING: readonly { warning: string; names: ReadonlySet<string> }[] = [
  { warning: "It can open, move and delete all your files.", names: words("explorer") },
  { warning: "It changes how Windows itself works.", names: words("systemsettings control rundll32 mmc") },
];

/** Folders whose programs are agent apps under a general name (an Electron app in development is `electron.exe`). */
const AGENT_FOLDER = /^(pure[- ]?studio|anthropicclaude|claude_.*|openai\.(codex|chatgpt).*)$/i;

/** `C:\X\Notes.EXE` and `Notes.exe.mui` become `notes`. */
const plainName = (file: string) =>
  win32
    .basename(file)
    .toLowerCase()
    .replace(/\.mui$/, "")
    .replace(/\.exe$/, "")
    .replace(/ /g, "-");

/** Why this program is never touched, or undefined. Goes by its file name, its original name and its folder. */
export function refusedProgram(path: string, originalName = ""): string | undefined {
  const names = [plainName(path), plainName(originalName)];
  const hit = REFUSED.find((group) => names.some((name) => group.names.has(name) || group.names.has(name.replace(/-/g, ""))));
  if (hit) return hit.why;
  return win32
    .normalize(path)
    .split("\\")
    .slice(0, -1)
    .some((folder) => AGENT_FOLDER.test(folder))
    ? "an agent app"
    : undefined;
}

/** The group with this program, by its file name or its original name. */
const among = <G extends { names: ReadonlySet<string> }>(groups: readonly G[], path: string, originalName = ""): G | undefined =>
  groups.find(({ names }) => names.has(plainName(path)) || names.has(plainName(originalName)));

/** The path as the list holds it. */
export const programKey = (path: string): string => win32.normalize(path).toLowerCase();

/** What may be done with a window, and why not more. */
export interface Verdict {
  /** `click`: everything but typing and keys. `none`: the user has not decided yet. */
  level: "none" | "click" | Level;
  why: string;
  /** What the user should know before they allow this program, in a sentence. */
  warning?: string;
}

export const mayLook = ({ level }: Verdict): boolean => level === "look" || mayAct({ level });
export const mayAct = ({ level }: Pick<Verdict, "level">): boolean => level === "click" || level === "act";

/** Judges one window by what the system says about it and by the user's list. */
export function judge(window: WindowInfo, permissions: Permissions): Verdict {
  if (!window.program) return { level: "never", why: "the system does not say which program this is" };
  if (window.kind === "terminal") return { level: "never", why: "a terminal or shell" };
  if (window.kind === "credentials") return { level: "never", why: "a security or sign-in dialog" };
  if (window.elevated) return { level: "never", why: "it runs with administrator rights" };
  if (window.title.toLowerCase().includes(SETTINGS_FILE)) return { level: "never", why: "it shows pure-computer's own settings" };
  return judgeProgram(window, permissions);
}

/** Judges a program that need not be open, by its path and by the user's list. */
export function judgeProgram({ program, originalName }: { program: string; originalName?: string }, permissions: Permissions): Verdict {
  const refused = refusedProgram(program, originalName);
  if (refused) return { level: "never", why: refused };
  const warning = among(FAR_REACHING, program, originalName)?.warning;
  const verdict = (level: Verdict["level"], why: string): Verdict => ({ level, why, ...(warning ? { warning } : {}) });
  const level = permissions.get(programKey(program));
  if (!level) return verdict("none", "the user has not allowed this program");
  if (level === "never") return verdict(level, "the user has forbidden this program");
  if (level === "look") return verdict(level, "the user has allowed looking only");
  const limit = among(LIMITED, program, originalName);
  return limit ? verdict(limit.level, limit.why) : verdict(level, "");
}
