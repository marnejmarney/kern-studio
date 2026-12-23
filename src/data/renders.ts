import type { ImageMetadata } from 'astro';
import type { ProjectSlug } from './routes';
import restaurantPreview from '@/assets/posters/restaurant-preview.jpg';
import restaurantWide from '@/assets/posters/restaurant-wide.jpg';
import automotivePreview from '@/assets/posters/automotive-preview.jpg';
import automotiveWide from '@/assets/posters/automotive-wide.jpg';
import realEstatePreview from '@/assets/posters/real-estate-preview.jpg';
import realEstateWide from '@/assets/posters/real-estate-wide.jpg';
import aiVoicePreview from '@/assets/posters/ai-voice-preview.jpg';
import aiVoiceWide from '@/assets/posters/ai-voice-wide.jpg';

/** Stills rendered from the 3D scenes: 2:1 for wide places, 16:10 for the cards. */
const wides: Record<ProjectSlug, ImageMetadata> = {
  restaurant: restaurantWide,
  automotive: automotiveWide,
  'real-estate': realEstateWide,
  'ai-voice': aiVoiceWide,
};
const previews: Record<ProjectSlug, ImageMetadata> = {
  restaurant: restaurantPreview,
  automotive: automotivePreview,
  'real-estate': realEstatePreview,
  'ai-voice': aiVoicePreview,
};
export const wide = (slug: ProjectSlug): ImageMetadata => wides[slug];
export const preview = (slug: ProjectSlug): ImageMetadata => previews[slug];

/** Where the subject stands in the wide still, for narrow crops on phones (object-position). */
export const subject: Record<ProjectSlug, string> = {
  restaurant: '60%',
  automotive: '66%',
  'real-estate': '74%',
  'ai-voice': '97%',
};
