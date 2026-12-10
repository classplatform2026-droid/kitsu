import { Mic, Sparkles } from 'lucide-react';
import { useKitsu } from '../../store/KitsuContext';
import { CharacterStudioPage } from '../CharacterStudio/CharacterStudioPage';
import { VoicePage } from '../Voice/VoicePage';

export function CharacterHubPage() {
  const { characterTab, setCharacterTab, emotion, settings } = useKitsu();

  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-5">
      {/* Unified Character Look & Voice Segmented Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex items-center gap-1 rounded-xl border border-[#2C3340] bg-[#161A22] p-1"
          role="tablist"
          aria-label="Character sections"
        >
          <button
            type="button"
            role="tab"
            aria-selected={characterTab === 'look'}
            onClick={() => setCharacterTab('look')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              characterTab === 'look'
                ? 'bg-[#223552] text-[#E8F0FF]'
                : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
            <span>Look &amp; Animations</span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={characterTab === 'voice'}
            onClick={() => setCharacterTab('voice')}
            className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              characterTab === 'voice'
                ? 'bg-[#223552] text-[#E8F0FF]'
                : 'text-[#8F9BAD] hover:text-[#E8F0FF]'
            }`}
          >
            <Mic className="h-3.5 w-3.5 text-[#5BA2FF] shrink-0" />
            <span>Voice &amp; Live Talk</span>
          </button>
        </div>

        <div className="text-xs text-[#8F9BAD]">
          Mood: <span className="text-[#E8F0FF]">{emotion}</span>
          <span aria-hidden="true"> · </span>
          <span>
            Voice: {settings.voice.ttsEnabled ? 'Enabled' : 'Muted'}
          </span>
        </div>
      </div>

      {characterTab === 'look' ? <CharacterStudioPage /> : <VoicePage />}
    </div>
  );
}
