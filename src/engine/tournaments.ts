import { TimeControl } from './types';

export interface GauntletEvent {
  id: string;
  title: string;
  tier: 'Club' | 'Master' | 'Grandmaster';
  description: string;
  botIds: [string, string, string];
  timeControl: TimeControl;
  trophyTitle: string;
  bannerImage?: string;
}

export interface GauntletRunState {
  eventId: string;
  active: boolean;
  roundIndex: number; // 0..2
  results: Array<'win' | 'draw' | 'loss'>;
  totalPoints: number;
  completed: boolean;
  trophyWon: boolean;
}

export const GAUNTLET_EVENTS: GauntletEvent[] = [
  {
    id: 'club_championship',
    title: 'Crown Club Open',
    tier: 'Club',
    description: 'Climb a 3-round Swiss gauntlet from 800 to 1600 Elo to claim the Club Championship Trophy.',
    botIds: ['casual', 'club', 'tournament'],
    timeControl: { id: 'rapid-10', label: '10 + 0', category: 'Rapid', initialSeconds: 600, incrementSeconds: 0 },
    trophyTitle: 'Club Open Champion',
    bannerImage: '/src/assets/images/gauntlet_club_open_1797400763994.jpg',
  },
  {
    id: 'im_norm_invitational',
    title: 'IM Norm Invitational',
    tier: 'Master',
    description: 'Face 1600, 2100, and 2850 Stockfish 19NNUE opponents in consecutive rounds. Score 2.0/3.0 to earn the Master Crown.',
    botIds: ['tournament', 'master', 'grandmaster'],
    timeControl: { id: 'rapid-10', label: '10 + 0', category: 'Rapid', initialSeconds: 600, incrementSeconds: 0 },
    trophyTitle: 'IM Norm Laureate',
    bannerImage: '/src/assets/images/gauntlet_im_norm_1797400763067.jpg',
  },
  {
    id: 'world_champion_gauntlet',
    title: 'World Champion Gauntlet',
    tier: 'Grandmaster',
    description: 'Survive Aria (2100), Magnus Engine (2850), and unthrottled Apex Stockfish 19 (3500) in blitz time controls.',
    botIds: ['master', 'grandmaster', 'apex'],
    timeControl: { id: 'blitz-3-2', label: '3 + 2', category: 'Blitz', initialSeconds: 180, incrementSeconds: 2 },
    trophyTitle: 'Apex Gauntlet Victor',
    bannerImage: '/src/assets/images/gauntlet_world_champ_1797400763866.jpg',
  },
];

export function createGauntletRun(eventId: string): GauntletRunState {
  return {
    eventId,
    active: true,
    roundIndex: 0,
    results: [],
    totalPoints: 0,
    completed: false,
    trophyWon: false,
  };
}

export function advanceGauntletRun(
  state: GauntletRunState,
  result: 'win' | 'draw' | 'loss'
): GauntletRunState {
  if (state.completed) return state;
  const pts = result === 'win' ? 1 : result === 'draw' ? 0.5 : 0;
  const nextResults = [...state.results, result];
  const nextPoints = Math.round((state.totalPoints + pts) * 2) / 2;
  const nextRound = state.roundIndex + 1;
  const isCompleted = nextResults.length >= 3;
  return {
    ...state,
    active: !isCompleted,
    roundIndex: isCompleted ? 2 : nextRound,
    results: nextResults,
    totalPoints: nextPoints,
    completed: isCompleted,
    trophyWon: isCompleted && nextPoints >= 2,
  };
}
