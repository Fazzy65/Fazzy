const ICONS: Record<string, string> = {
  home: 'M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z',
  folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  film: 'M4 4h16v16H4zM8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4',
  upload: 'M12 16V4m0 0L7 9m5-5 5 5M4 20h16',
  download: 'M12 4v12m0 0-5-5m5 5 5-5M4 20h16',
  trash: 'M4 7h16M9 7V4h6v3m-8 0 1 13h8l1-13M10 11v6M14 11v6',
  edit: 'M4 20h4l10-10-4-4L4 16zM14 6l4 4',
  copy: 'M8 8h11v11H8zM5 16V5h11',
  logout: 'M15 4h4a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1h-4M10 17l-5-5 5-5M5 12h11',
  install: 'M12 3v12m0 0-4-4m4 4 4-4M5 21h14',
  retry: 'M4 4v6h6M20 20v-6h-6M5 12a7 7 0 0 1 12-5l3 3M19 12a7 7 0 0 1-12 5l-3-3',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'M4 12l5 5L20 6',
  spark: 'M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  archive: 'M4 4h16v4H4zM5 8v12h14V8M10 12h4',
  clock: 'M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z',
  alert: 'M12 4 3 20h18zM12 10v4M12 17h.01',
  arrowLeft: 'M19 12H5m0 0 6-6m-6 6 6 6',
  chevronRight: 'M9 5l7 7-7 7',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 10-4.5-2-8-5-8-10V6z',
};

const FILLED = new Set(['play', 'spark']);

export default function Icon({ name, size = 20 }: { name: keyof typeof ICONS | string; size?: number }) {
  const d = ICONS[name] ?? ICONS.alert ?? '';
  const filled = FILLED.has(name) || name === 'play';
  const playPath = name === 'play' ? 'M7 4l13 8-13 8z' : d;
  return (
    <svg
      className="icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={playPath} />
    </svg>
  );
}
