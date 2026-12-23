import type { ButtonHTMLAttributes } from 'react';

export type IconName =
  | 'add'
  | 'back'
  | 'chart'
  | 'close'
  | 'delete'
  | 'down'
  | 'history'
  | 'save'
  | 'search'
  | 'tag'
  | 'up';

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, React.ReactNode> = {
    add: <path d="M12 5v14M5 12h14" />,
    back: <><path d="m15 18-6-6 6-6" /><path d="M9 12h10" /></>,
    chart: <><path d="M4 19V5" /><path d="M4 19h16" /><path d="m7 15 4-4 3 2 5-7" /></>,
    close: <path d="m6 6 12 12M18 6 6 18" />,
    delete: <><path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="m7 7 1 13h8l1-13" /><path d="M10 11v5M14 11v5" /></>,
    down: <path d="m6 9 6 6 6-6" />,
    history: <><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l3 2" /></>,
    save: <><path d="M5 4h12l2 2v14H5z" /><path d="M8 4v6h8V4M8 20v-6h8v6" /></>,
    search: <><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></>,
    tag: <><path d="M4 11.5V4h7.5L20 12.5 12.5 20z" /><circle cx="8.5" cy="8.5" r="1" /></>,
    up: <path d="m6 15 6-6 6 6" />,
  };
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">{paths[name]}</svg>;
}

type IconButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: IconName;
  label: string;
  tone?: 'default' | 'danger' | 'primary';
};

export function IconButton({ icon, label, tone = 'default', className = '', ...props }: IconButtonProps) {
  return (
    <button type="button" {...props} className={`icon-button ${tone} ${className}`.trim()} aria-label={label} title={label}>
      <Icon name={icon} />
    </button>
  );
}
