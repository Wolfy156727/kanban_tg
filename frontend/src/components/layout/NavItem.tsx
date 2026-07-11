import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

interface NavItemProps {
  id: string;
  icon: any;
  label: string;
  hasBadge?: boolean;
  activeTab: string;
  setActiveTab: (id: string) => void;
  breakpoint: string;
}

export const NavItem = ({ id, icon: Icon, label, hasBadge, activeTab, setActiveTab, breakpoint }: NavItemProps) => {
  const isActive = activeTab === id;
  const isWide = breakpoint === 'wide';
  
  return (
    <button 
      onClick={() => setActiveTab(id)} 
      className={cn(
        "flex flex-col items-center justify-center transition-all gap-1",
        isWide ? "flex-row w-full justify-start px-5 py-3.5 gap-4 rounded-2xl" : "flex-1 min-w-0",
        isActive ? "text-brand-accent bg-brand-accent/[0.03]" : "text-brand-muted hover:text-brand-text"
      )}
    >
      <div className={cn("relative p-2.5 rounded-2xl transition-all", isActive && !isWide ? "bg-brand-accent/10 shadow-sm" : "")}>
        <Icon size={isWide ? 20 : 24} strokeWidth={isActive ? 2.5 : 2} />
        {hasBadge && <div className="absolute top-2 right-2 w-2.5 h-2.5 bg-brand-accent rounded-full border-2 border-surface shadow-sm" />}
      </div>
      <span className={cn(
        "text-[9px] font-medium uppercase tracking-wide max-w-full truncate",
        isWide ? "text-sm normal-case tracking-tight font-medium" : ""
      )}>
        {label}
      </span>
    </button>
  );
};
