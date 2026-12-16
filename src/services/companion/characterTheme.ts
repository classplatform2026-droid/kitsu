import type { KitsuAccessoryId, KitsuFurVariant } from '../../types/kitsu';

export interface KitsuPalette {
  id: KitsuFurVariant;
  label: string;
  subtitle: string;
  swatchHex: string;
  furStops: [string, string, string];
  furShadow: string;
  furHighlight: string;
  furCheekTuft: string;
  outline: string;
  browStroke: string;
  muzzleCream: string;
  muzzleShadow: string;
  earDarkTip: string;
  earInner: string;
  earTuft: string;
  scarfStops: [string, string];
  scarfDarkFold: string;
  scarfStroke: string;
  scarfHighlight: string;
  scarfKnot: string;
  irisStops: [string, string, string, string];
  irisRimGlow: string;
  pawPad: string;
  tailTip: string;
}

export const KITSU_PALETTES: Record<KitsuFurVariant, KitsuPalette> = {
  classic_fox: {
    id: 'classic_fox',
    label: 'Classic Fox',
    subtitle: 'Warm amber coat & crimson scarf',
    swatchHex: '#F58642',
    furStops: ['#FFA96B', '#F58642', '#DC6424'],
    furShadow: '#B84C1C',
    furHighlight: '#FFCA99',
    furCheekTuft: '#FA9C5C',
    outline: '#A84418',
    browStroke: '#7C2D12',
    muzzleCream: '#FFF8EE',
    muzzleShadow: '#EAD3BE',
    earDarkTip: '#A84116',
    earInner: '#FDE8D4',
    earTuft: '#FFF8EE',
    scarfStops: ['#EF4E56', '#B92B33'],
    scarfDarkFold: '#9E1F27',
    scarfStroke: '#78141A',
    scarfHighlight: '#FCA5A5',
    scarfKnot: '#D4353E',
    irisStops: ['#7C2D12', '#D97706', '#F59E0B', '#FDE68A'],
    irisRimGlow: '#FEF3C7',
    pawPad: '#F8A5A5',
    tailTip: '#FFF8EE',
  },
  arctic_fox: {
    id: 'arctic_fox',
    label: 'Arctic Snow',
    subtitle: 'Frost white coat & sapphire scarf',
    swatchHex: '#E2E8F0',
    furStops: ['#FFFFFF', '#E6EEF8', '#C6D4E6'],
    furShadow: '#9FB3CC',
    furHighlight: '#FFFFFF',
    furCheekTuft: '#EEF4FB',
    outline: '#5B6E87',
    browStroke: '#3B4D63',
    muzzleCream: '#FFFFFF',
    muzzleShadow: '#DCE6F2',
    earDarkTip: '#90A4BE',
    earInner: '#FDECF2',
    earTuft: '#FFFFFF',
    scarfStops: ['#3B82F6', '#1D4ED8'],
    scarfDarkFold: '#1E40AF',
    scarfStroke: '#172554',
    scarfHighlight: '#BFDBFE',
    scarfKnot: '#2563EB',
    irisStops: ['#1E3A8A', '#2563EB', '#60A5FA', '#BAE6FD'],
    irisRimGlow: '#E0F2FE',
    pawPad: '#F9A8D4',
    tailTip: '#FFFFFF',
  },
  sakura_fox: {
    id: 'sakura_fox',
    label: 'Sakura Spirit',
    subtitle: 'Blossom pink coat & plum scarf',
    swatchHex: '#F472B6',
    furStops: ['#FBCFE8', '#F472B6', '#DB3E8E'],
    furShadow: '#B5266F',
    furHighlight: '#FCE7F3',
    furCheekTuft: '#F9A8D4',
    outline: '#8B1A53',
    browStroke: '#6D1340',
    muzzleCream: '#FFF5F8',
    muzzleShadow: '#F5D0DF',
    earDarkTip: '#A31D62',
    earInner: '#FFE4EE',
    earTuft: '#FFF5F8',
    scarfStops: ['#A855F7', '#7E22CE'],
    scarfDarkFold: '#6B21A8',
    scarfStroke: '#4C1D95',
    scarfHighlight: '#E9D5FF',
    scarfKnot: '#9333EA',
    irisStops: ['#831843', '#E11D48', '#FB7185', '#FECDD3'],
    irisRimGlow: '#FFE4E6',
    pawPad: '#FDA4AF',
    tailTip: '#FFF5F8',
  },
  midnight_kitsune: {
    id: 'midnight_kitsune',
    label: 'Midnight Kitsune',
    subtitle: 'Indigo starlight coat & teal scarf',
    swatchHex: '#6366F1',
    furStops: ['#818CF8', '#4F46E5', '#312E81'],
    furShadow: '#231F66',
    furHighlight: '#C7D2FE',
    furCheekTuft: '#6366F1',
    outline: '#1E1B4B',
    browStroke: '#1E1B4B',
    muzzleCream: '#EEF2FF',
    muzzleShadow: '#C7D2FE',
    earDarkTip: '#1E1B4B',
    earInner: '#DDD6FE',
    earTuft: '#EEF2FF',
    scarfStops: ['#14B8A6', '#0F766E'],
    scarfDarkFold: '#115E59',
    scarfStroke: '#134E4A',
    scarfHighlight: '#99F6E4',
    scarfKnot: '#0D9488',
    irisStops: ['#78350F', '#D97706', '#FBBF24', '#FEF08A'],
    irisRimGlow: '#FEF9C3',
    pawPad: '#F472B6',
    tailTip: '#EEF2FF',
  },
};

export const KITSU_ACCESSORIES: Array<{
  id: KitsuAccessoryId;
  label: string;
  hint: string;
}> = [
  { id: 'none', label: 'None', hint: 'Clean natural look' },
  { id: 'round_glasses', label: 'Glasses', hint: 'Slim brass frames' },
  { id: 'coding_visor', label: 'Study Visor', hint: 'Translucent blue lens' },
  { id: 'sakura_clip', label: 'Blossom Pin', hint: 'Sakura hair charm' },
  { id: 'cozy_beret', label: 'Cozy Beret', hint: 'Plush studio beret' },
];

export function resolveKitsuPalette(variant?: KitsuFurVariant | string): KitsuPalette {
  if (variant && variant in KITSU_PALETTES) {
    return KITSU_PALETTES[variant as KitsuFurVariant];
  }
  return KITSU_PALETTES.classic_fox;
}
