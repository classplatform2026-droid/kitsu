import { Mic, Sparkles } from 'lucide-react';
import { useKitsu } from '../../store/KitsuContext';
import { CharacterStudioPage } from '../CharacterStudio/CharacterStudioPage';
import { VoicePage } from '../Voice/VoicePage';

export function CharacterHubPage() {
  const { characterTab, setCharacterTab } = useKitsu();

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 py-1">
      <div className="flex items-center justify-between border-b border-[#2C3340] pb-3">
        <div className="max-w-full overflow-x-auto no-scrollbar">
          <div
            className="inline-flex items-center gap-1 rounded-lg border border-[#2C3340] bg-[#161A22] p-1"
            role="tablist"
            aria-label="Character sections"
          >
            <button
              type="button"
              role="tab"
              aria-selected={characterTab === 'look'}
              onClick={() => setCharacterTab('look')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                characterTab === 'look'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>Appearance</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={characterTab === 'voice'}
              onClick={() => setCharacterTab('voice')}
              className={`inline-flex min-h-[40px] md:min-h-0 items-center gap-2 rounded-md px-3.5 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                characterTab === 'voice'
                  ? 'bg-[#223552] text-[#E8F0FF]'
                  : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
              }`}
            >
              <Mic className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
              <span>Voice</span>
            </button>
          </div>
        </div>
      </div>

      {characterTab === 'look' ? <CharacterStudioPage /> : <VoicePage />}
    </div>
  );
}
