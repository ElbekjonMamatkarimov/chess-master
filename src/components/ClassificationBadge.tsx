import React from 'react';
import { MoveClassification } from '../engine/types';

export interface ClassificationMeta {
  label: string;
  symbol: string;
  bgClass: string;
  textClass: string;
  hexColor: string;
}

export const CLASSIFICATION_META: Record<MoveClassification, ClassificationMeta> = {
  brilliant: {
    label: 'Brilliant',
    symbol: '!!',
    bgClass: 'bg-cyan-500',
    textClass: 'text-cyan-300',
    hexColor: '#06B6D4',
  },
  great: {
    label: 'Great',
    symbol: '!',
    bgClass: 'bg-sky-500',
    textClass: 'text-sky-300',
    hexColor: '#38BDF8',
  },
  best: {
    label: 'Best',
    symbol: '★',
    bgClass: 'bg-emerald-500',
    textClass: 'text-emerald-300',
    hexColor: '#10B981',
  },
  excellent: {
    label: 'Excellent',
    symbol: '✓',
    bgClass: 'bg-emerald-600',
    textClass: 'text-emerald-200',
    hexColor: '#34D399',
  },
  good: {
    label: 'Good',
    symbol: '•',
    bgClass: 'bg-teal-600',
    textClass: 'text-teal-200',
    hexColor: '#2DD4BF',
  },
  book: {
    label: 'Book',
    symbol: '📖',
    bgClass: 'bg-amber-700',
    textClass: 'text-amber-300',
    hexColor: '#D97706',
  },
  inaccuracy: {
    label: 'Inaccuracy',
    symbol: '?!',
    bgClass: 'bg-amber-500',
    textClass: 'text-amber-300',
    hexColor: '#F59E0B',
  },
  mistake: {
    label: 'Mistake',
    symbol: '?',
    bgClass: 'bg-orange-500',
    textClass: 'text-orange-300',
    hexColor: '#F97316',
  },
  miss: {
    label: 'Miss',
    symbol: '✕',
    bgClass: 'bg-rose-500',
    textClass: 'text-rose-300',
    hexColor: '#F43F5E',
  },
  blunder: {
    label: 'Blunder',
    symbol: '??',
    bgClass: 'bg-red-600',
    textClass: 'text-red-400',
    hexColor: '#DC2626',
  },
};

export const CLASSIFICATION_ORDER: MoveClassification[] = [
  'brilliant',
  'great',
  'best',
  'excellent',
  'good',
  'book',
  'inaccuracy',
  'mistake',
  'miss',
  'blunder',
];

export const BoardMoveBadge: React.FC<{
  classification: MoveClassification;
  size?: 'sm' | 'md';
}> = ({ classification, size = 'md' }) => {
  const meta = CLASSIFICATION_META[classification];
  const dims = size === 'sm' ? 'w-4 h-4 text-[9px]' : 'w-6 h-6 text-[11px]';

  return (
    <span
      title={meta.label}
      className={`inline-flex items-center justify-center rounded-full font-mono font-bold text-white shadow-md ring-2 ring-[#111317] select-none leading-none ${dims} ${meta.bgClass}`}
    >
      {meta.symbol}
    </span>
  );
};
