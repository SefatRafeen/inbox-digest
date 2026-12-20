import type { ThemeId } from './types';

export const THEME_IDS: ThemeId[] = [
  'default', 'ocean', 'sunset', 'forest', 'rose', 'lavender', 'midnight',
  'honey', 'coral', 'mint', 'lemon', 'grape', 'lagoon', 'blush',
];

export const THEME_META: Record<ThemeId, { name: string; colors: string[] }> = {
  default: { name: 'Current', colors: ['#07031d', '#f4e9cf', '#ffd60a', '#a259ff'] },
  ocean: { name: 'Ocean Breeze', colors: ['#e8fbff', '#b8f1f5', '#0284c7', '#2dd4bf'] },
  sunset: { name: 'Sunset Sorbet', colors: ['#fff3e0', '#ffe0b5', '#ff7a59', '#ffb347'] },
  forest: { name: 'Forest Mint', colors: ['#eafaf0', '#c8eed6', '#15803d', '#2fbf8a'] },
  rose: { name: 'Rose Petal', colors: ['#fff1f5', '#ffe0ec', '#e91e63', '#ff8fab'] },
  lavender: { name: 'Lavender Dream', colors: ['#f5f0ff', '#e6ddff', '#7c3aed', '#c084fc'] },
  midnight: { name: 'Midnight Neon', colors: ['#050510', '#0f1230', '#00e5ff', '#ff2e9a'] },
  honey: { name: 'Honey Gold', colors: ['#fff8e1', '#ffe082', '#b8860b', '#ff8f00'] },
  coral: { name: 'Coral Peach', colors: ['#fff5f0', '#ffd9c4', '#e11d48', '#ffb199'] },
  mint: { name: 'Mint Sky', colors: ['#f0fdf4', '#bbf7d0', '#15803d', '#4ade80'] },
  lemon: { name: 'Lemon Sorbet', colors: ['#fefce8', '#fef9c3', '#ca8a04', '#facc15'] },
  grape: { name: 'Grape Soda', colors: ['#faf5ff', '#e9d5ff', '#7e22ce', '#c084fc'] },
  lagoon: { name: 'Teal Lagoon', colors: ['#f0fdfa', '#99f6e4', '#0f766e', '#2dd4bf'] },
  blush: { name: 'Blush Pink', colors: ['#fdf2f8', '#fbcfe8', '#be185d', '#f9a8d4'] },
};
