import { SeatClass } from '@core/models/fleet-news.model';

export function seatTypeColor(colorHex: string | null | undefined, seatClass: SeatClass): string {
  if (colorHex) return colorHex;

  switch (seatClass) {
    case 'BUSINESS':
      return 'var(--color-accent)';
    case 'PREMIUM_ECONOMY':
      return 'var(--color-warning)';
    default:
      return 'var(--color-primary-bright)';
  }
}

export function contrastTextColor(background: string): string {
  return contrastRatio(background, '#ffffff') >= 4.5 ? '#ffffff' : '#03121a';
}

export function relativeLuminance(hex: string): number {
  const match = hex.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) return 0;

  const raw = match[1];
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((channel) => channel + channel)
          .join('')
      : raw;
  const red = parseInt(full.slice(0, 2), 16);
  const green = parseInt(full.slice(2, 4), 16);
  const blue = parseInt(full.slice(4, 6), 16);

  return (
    0.2126 * channelToLinear(red) +
    0.7152 * channelToLinear(green) +
    0.0722 * channelToLinear(blue)
  );
}

export function contrastRatio(a: string, b: string): number {
  const luminanceA = relativeLuminance(a);
  const luminanceB = relativeLuminance(b);
  const light = Math.max(luminanceA, luminanceB);
  const dark = Math.min(luminanceA, luminanceB);
  return (light + 0.05) / (dark + 0.05);
}

function channelToLinear(value: number): number {
  const channel = value / 255;
  return channel <= 0.03928
    ? channel / 12.92
    : Math.pow((channel + 0.055) / 1.055, 2.4);
}
