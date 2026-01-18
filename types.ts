
export interface Team {
  name: string;
  aliases: string[];
  logo: string;
  league: string;
}

export interface User {
  id: string;
  email: string;
  name: string;
  avatar?: string;
  provider: 'email' | 'google';
}

export interface MatchAnalysis {
  content: string;
  groundingSources?: { title: string; uri: string }[];
  timestamp: string;
}

export type AnalysisDepth = 'quick' | 'standard' | 'comprehensive';

export type Language = 'en' | 'bg' | 'de';

export interface League {
  id: string;
  name: string;
  acronym: string;
  description: string;
  characteristics: string;
}

export interface LiveScoreData {
  content: string;
  groundingSources?: { title: string; uri: string }[];
  timestamp: string;
}

export interface CalendarMatch {
  league: string;
  homeTeam: string;
  awayTeam: string;
  time: string;
  date: string;
}

export interface MatchCalendarData {
  matches: CalendarMatch[];
  groundingSources?: { title: string; uri: string }[];
  timestamp: string;
}
