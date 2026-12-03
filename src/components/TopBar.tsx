import React from 'react';
import { Upload } from 'lucide-react';

interface TopBarProps {
  isLibraryOpen: boolean;
  isMicActive: boolean;
  onSelectStage: () => void;
  onToggleLibrary: () => void;
  onToggleMic: () => void;
  onCycleMode: () => void;
  onUploadClick: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  isLibraryOpen,
  isMicActive,
  onSelectStage,
  onToggleLibrary,
  onToggleMic,
  onCycleMode,
  onUploadClick,
}) => {
  return (
    <header className="relative z-20 flex items-center justify-between gap-8 px-6 py-4 bg-[#06070B]/70 backdrop-blur-md border-b border-white/10">
      {/* Zone 1: Single-line brand wordmark */}
      <button
        type="button"
        onClick={onSelectStage}
        className="font-display text-lg font-bold tracking-tight text-[#F4F5F8] whitespace-nowrap shrink-0 hover:opacity-90 transition-opacity focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-400 cursor-pointer"
      >
        PrismBeat
      </button>

      {/* Zone 2: Clean single-line text navigation links */}
      <nav
        aria-label="Primary navigation"
        className="hidden md:flex items-center gap-7 text-sm font-medium text-[#A1A7B3]"
      >
        <button
          type="button"
          onClick={onSelectStage}
          className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 border-b ${
            !isLibraryOpen
              ? 'text-[#F4F5F8] border-amber-400/80'
              : 'border-transparent hover:text-[#F4F5F8] hover:border-white/30'
          }`}
        >
          Stage
        </button>
        <button
          type="button"
          onClick={onToggleLibrary}
          className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 border-b ${
            isLibraryOpen
              ? 'text-[#F4F5F8] border-amber-400/80'
              : 'border-transparent hover:text-[#F4F5F8] hover:border-white/30'
          }`}
        >
          Demo Tracks
        </button>
        <button
          type="button"
          onClick={onCycleMode}
          className="whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 border-b border-transparent hover:text-[#F4F5F8] hover:border-white/30"
        >
          Switch Visual
        </button>
        <button
          type="button"
          onClick={onToggleMic}
          className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer pb-0.5 border-b ${
            isMicActive
              ? 'text-amber-300 border-amber-400'
              : 'border-transparent hover:text-[#F4F5F8] hover:border-white/30'
          }`}
        >
          {isMicActive ? 'Stop Mic' : 'Live Mic'}
        </button>
      </nav>

      {/* Zone 3: Single primary CTA */}
      <div className="flex items-center shrink-0">
        <button
          type="button"
          onClick={onUploadClick}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#06070B] bg-amber-400 rounded-lg hover:bg-amber-300 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-300"
        >
          <Upload className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Upload Song</span>
        </button>
      </div>
    </header>
  );
};
