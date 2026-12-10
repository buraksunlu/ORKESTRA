'use strict';
// The window's twelve themes. A theme's colours, type, corners and density are the CSS tokens in its
// [data-theme] block (../shared/theme-tokens.css); the seven newer ones also have style rules of their own
// (theme-styles.css). Its terminal settings are here, so the panes change with the rest of the window. Loaded before app.js; applyTheme uses terms, fitTerm and S from app.js when it is called.

// The sixteen terminal colours stay the same in every theme: Claude Code draws its own colours with them, and
// every terminal is dark (Paper's and Liquid's too, though the window around them is light), so they read on each.
const ANSI_COLORS = {
  black: '#1b1f24', red: '#ff6366', green: '#85df5e', yellow: '#f1c655',
  blue: '#5fb9ff', magenta: '#cea5ff', cyan: '#3addc4', white: '#dce3ed',
  brightBlack: '#5c6675', brightRed: '#ff8a8c', brightGreen: '#b0ee94', brightYellow: '#f7d987',
  brightBlue: '#8fd0ff', brightMagenta: '#ddbfff', brightCyan: '#7beedb', brightWhite: '#ffffff',
};

// `terminal.background`, `foreground` and `cursor` repeat the theme's --term-bg, --term-text and --accent, so the
// terminal has no seam with the pane around it (test/themes.test.js checks they match). `selection` is the
// accent dimmed far enough that selected text stays readable.
const THEMES = [
  {
    id: 'orkestra',
    name: 'Podium',
    about: () => translate('Mora çalan koyu tonlar, dengeli köşeler. Varsayılan.'),
    terminal: {
      fontFamily: "Menlo, 'SF Mono', 'Cascadia Mono', Consolas, monospace",
      lineHeight: 1.25,
      cursorStyle: 'block',
      cursorBlink: true,
      background: '#110f17',
      foreground: '#e2e0ee',
      cursor: '#a28fff',
      selection: '#40366a',
    },
  },
  {
    id: 'graphite',
    name: 'Graphite',
    about: () => translate('Nötr çelik grisi, mavi vurgu, keskin köşeler ve sık liste.'),
    terminal: {
      fontFamily: "'SF Mono', Menlo, 'Cascadia Mono', Consolas, monospace",
      lineHeight: 1.15,
      cursorStyle: 'bar',
      cursorBlink: false,
      background: '#0f1012',
      foreground: '#e6e8eb',
      cursor: '#6aa6ff',
      selection: '#26405f',
    },
  },
  {
    id: 'lagoon',
    name: 'Lagoon',
    about: () => translate('Derin deniz mavisi, yuvarlak yazı ve köşeler, ferah liste.'),
    terminal: {
      fontFamily: "'SF Mono', Menlo, 'Cascadia Mono', Consolas, monospace",
      lineHeight: 1.35,
      cursorStyle: 'bar',
      cursorBlink: true,
      background: '#0a171b',
      foreground: '#dff3f1',
      cursor: '#48c7f0',
      selection: '#1b4a5a',
    },
  },
  {
    id: 'dusk',
    name: 'Dusk',
    about: () => translate('Sıcak mürdüm tonları, gül rengi vurgu, Avenir yazı ve yumuşak köşeler.'),
    terminal: {
      fontFamily: "Menlo, 'SF Mono', 'Cascadia Mono', Consolas, monospace",
      lineHeight: 1.3,
      cursorStyle: 'underline',
      cursorBlink: true,
      background: '#160e13',
      foreground: '#f2e4ea',
      cursor: '#ff8cc6',
      selection: '#5a2c45',
    },
  },
  {
    id: 'mono',
    name: 'Mono',
    about: () => translate('Yalnız siyah ve griler; renk sadece durumlarda. Her yer mono yazı, köşeler kare.'),
    terminal: {
      fontFamily: "'SF Mono', Menlo, 'Cascadia Mono', Consolas, monospace",
      lineHeight: 1.2,
      cursorStyle: 'block',
      cursorBlink: false,
      background: '#050505',
      foreground: '#f5f5f5',
      cursor: '#f2f2f2',
      selection: '#3a3a3a',
    },
  },
  {
    id: 'neon',
    name: 'Neon',
    about: () => translate('Synthwave gecesi: ızgara ufuk, macenta ve camgöbeği ışıma, dar büyük harfler.'),
    terminal: {
      fontFamily: "'SF Mono', Menlo, 'Cascadia Mono', Consolas, monospace",
      lineHeight: 1.3,
      cursorStyle: 'bar',
      cursorBlink: true,
      background: '#0d0819',
      foreground: '#f1e8ff',
      cursor: '#ff4fd8',
      selection: '#5a2160',
    },
  },
  {
    id: 'paper',
    name: 'Paper',
    about: () => translate('Tek açık tema: kâğıt zemin, mürekkep yazı, serif ve kıl çizgiler; terminal koyu kart.'),
    terminal: {
      fontFamily: "'SF Mono', Menlo, 'Cascadia Mono', Consolas, monospace",
      lineHeight: 1.3,
      cursorStyle: 'underline',
      cursorBlink: false,
      background: '#211e1a',
      foreground: '#ece4d6',
      cursor: '#2d5bc4',
      selection: '#3d4a68',
    },
  },
  {
    id: 'phosphor',
    name: 'Phosphor',
    about: () => translate('Yeşil fosfor ekran: siyah üstüne yeşil, tarama çizgileri, her yer Monaco.'),
    terminal: {
      fontFamily: "Monaco, 'SF Mono', Menlo, 'Cascadia Mono', Consolas, monospace",
      lineHeight: 1.2,
      cursorStyle: 'block',
      cursorBlink: true,
      background: '#020904',
      foreground: '#8af5a6',
      cursor: '#d9ffe0',
      selection: '#1d5a2e',
    },
  },
  {
    id: 'glass',
    name: 'Glass',
    about: () => translate('Kutup ışığı üstünde buzlu cam; bölmeler aralıklı ve havada, köşeler büyük.'),
    terminal: {
      fontFamily: "'SF Mono', Menlo, 'Cascadia Mono', Consolas, monospace",
      lineHeight: 1.35,
      cursorStyle: 'bar',
      cursorBlink: true,
      background: '#0b1020',
      foreground: '#eef2ff',
      cursor: '#6ff0e6',
      selection: '#24485a',
    },
  },
  {
    id: 'brutalist',
    name: 'Brutalist',
    about: () => translate('Ham ve yüksek sesli: kalın çerçeve, sert gölge, kare köşe, kalın büyük harfler.'),
    terminal: {
      fontFamily: "Menlo, 'SF Mono', 'Cascadia Mono', Consolas, monospace",
      lineHeight: 1.2,
      cursorStyle: 'block',
      cursorBlink: false,
      background: '#101010',
      foreground: '#f4f4f4',
      cursor: '#3b5bff',
      selection: '#2a3878',
    },
  },
  {
    id: 'blueprint',
    name: 'Blueprint',
    about: () => translate('Teknik çizim: mavi zemin, çizim ızgarası, kesikli çerçeveler, DIN harfler.'),
    terminal: {
      fontFamily: "'SF Mono', Menlo, 'Cascadia Mono', Consolas, monospace",
      lineHeight: 1.25,
      cursorStyle: 'underline',
      cursorBlink: true,
      background: '#082150',
      foreground: '#eaf3ff',
      cursor: '#9fe7ff',
      selection: '#2b5a9a',
    },
  },
  {
    id: 'liquid',
    name: 'Liquid',
    about: () => translate('macOS\'un sıvı camı: renkli zemin üstünde şeffaf, parlak kenarlı paneller ve kapsül düğmeler.'),
    terminal: {
      fontFamily: "'SF Mono', Menlo, 'Cascadia Mono', Consolas, monospace",
      lineHeight: 1.35,
      cursorStyle: 'bar',
      cursorBlink: true,
      background: '#1c1e26',
      foreground: '#eef1f7',
      cursor: '#0a7aff',
      selection: '#24426e',
    },
  },
];

function themeById(id) {
  return THEMES.find((theme) => theme.id === id) || THEMES[0];
}

// The xterm options a theme sets; getTerm (app.js) starts every terminal with them.
function terminalOptions(theme) {
  const settings = theme.terminal;
  return {
    fontFamily: settings.fontFamily,
    lineHeight: settings.lineHeight,
    cursorStyle: settings.cursorStyle,
    cursorBlink: settings.cursorBlink,
    theme: {
      ...ANSI_COLORS,
      background: settings.background,
      foreground: settings.foreground,
      cursor: settings.cursor,
      cursorAccent: settings.background,
      selectionBackground: settings.selection,
    },
  };
}

let appliedThemeId = THEMES[0].id;

// Puts the theme on the window and on every open terminal. The panes on screen are fitted again, as a new line
// height or font changes how many rows they hold.
function applyTheme(id) {
  const theme = themeById(id);
  if (theme.id === appliedThemeId && document.documentElement.dataset.theme) return;
  appliedThemeId = theme.id;
  document.documentElement.dataset.theme = theme.id;
  const options = terminalOptions(theme);
  for (const [key, entry] of terms) {
    Object.assign(entry.term.options, options); // each option is a setter in xterm, so this applies them
    if (S.visible.includes(key)) fitTerm(key);
  }
}

if (typeof module !== 'undefined') module.exports = { THEMES, themeById, terminalOptions };
