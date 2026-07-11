import { useTranslation } from 'react-i18next';
import { ChevronDown } from 'lucide-react';
import { useState, useRef, useEffect } from 'react';
import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const LanguageSwitcher = () => {
  const { i18n } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  const languages = [
    { code: 'en', label: 'EN', full: 'English' },
    { code: 'ru', label: 'RU', full: 'Русский' }
  ];

  const currentLanguage = languages.find(l => l.code === i18n.language) || languages[0];

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const changeLanguage = (code: string) => {
    i18n.changeLanguage(code);
    localStorage.setItem('language', code);
    setIsOpen(false);
  };

  return (
    <div className="relative" ref={dropdownRef}>
      <button 
        onClick={() => setIsOpen(!isOpen)}
        className="flex items-center gap-2 px-3 py-2 rounded-xl bg-brand-accent/10 border border-brand-accent/30 hover:border-brand-accent/50 transition-all"
      >
        <span className="text-[10px] font-semibold uppercase tracking-widest text-brand-accent">{currentLanguage.label}</span>
        <ChevronDown size={14} className={cn("text-brand-accent/70 transition-transform", isOpen && "rotate-180")} />
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-32 bg-surface border border-brand-border rounded-xl shadow-brand-xl z-[100] overflow-hidden backdrop-blur-sm">
          {languages.map((lang) => (
            <button
              key={lang.code}
              onClick={() => changeLanguage(lang.code)}
              className={cn(
                "w-full px-4 py-3 text-left text-[10px] font-normal uppercase tracking-widest transition-colors",
                i18n.language === lang.code ? "bg-brand-accent text-white" : "text-brand-muted hover:bg-surface2 hover:text-brand-text"
              )}
            >
              {lang.full}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default LanguageSwitcher;
