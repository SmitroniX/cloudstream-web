import {
  Bookmark,
  Download,
  Home,
  Puzzle,
  Search,
  Settings,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { NavTab } from '../types/cloudstream';

interface NavItem {
  id: NavTab;
  label: string;
  icon: typeof Home;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'library', label: 'Library', icon: Bookmark },
  { id: 'extensions', label: 'Extensions', icon: Puzzle },
  { id: 'downloads', label: 'Downloads', icon: Download },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export function Sidebar() {
  const { activeTab, setActiveTab, closeMediaDetails, selectedMedia } = useApp();

  const handleNav = (id: NavTab) => {
    if (selectedMedia) closeMediaDetails();
    setActiveTab(id);
  };

  return (
    <aside className="flex w-[74px] shrink-0 flex-col items-center border-r border-white/[0.07] bg-[#0B0D14] py-4 select-none">
      {/* Brand Mark */}
      <button
        type="button"
        onClick={() => handleNav('home')}
        title="CloudStream Desktop"
        className="mb-6 flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-500 to-blue-600 text-white shadow-lg shadow-blue-600/25 transition-transform hover:scale-105"
      >
        <svg
          viewBox="0 0 24 24"
          className="h-5 w-5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M5 15.5A4.5 4.5 0 0 1 8.5 7.2a5.5 5.5 0 0 1 10.2 1.8A3.8 3.8 0 0 1 18.5 16H6.5" />
          <polygon points="10 10.5 15 13 10 15.5" fill="currentColor" stroke="none" />
        </svg>
      </button>

      {/* Navigation Items */}
      <nav className="flex flex-1 flex-col items-center gap-2 w-full px-2">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id && !selectedMedia;
          return (
            <button
              key={id}
              type="button"
              onClick={() => handleNav(id)}
              title={label}
              className={`group relative flex w-full flex-col items-center justify-center gap-1 rounded-xl py-2.5 transition-all ${
                isActive
                  ? 'bg-blue-500/15 text-blue-400'
                  : 'text-slate-400 hover:bg-white/[0.05] hover:text-slate-100'
              }`}
            >
              {isActive && (
                <span className="absolute left-0 top-2.5 bottom-2.5 w-[3px] rounded-r-full bg-blue-400" />
              )}
              <Icon className="h-[19px] w-[19px]" />
              <span className="text-[10px] font-medium tracking-tight">
                {label}
              </span>
            </button>
          );
        })}
      </nav>
    </aside>
  );
}
