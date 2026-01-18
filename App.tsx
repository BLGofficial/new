import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Team, MatchAnalysis, AnalysisDepth, League, LiveScoreData, Language, User } from './types';
import { LEAGUES, TEAMS_DATABASE, TRENDING_MATCHES, TRANSLATIONS } from './constants';
import { generateMatchAnalysis, fetchLiveScores } from './services/geminiService';
import { getSupabase, initializeSupabase, isSupabaseInitialized } from './services/supabase';
import AnalysisResult from './components/AnalysisResult';
import LiveScoreTicker from './components/LiveScoreTicker';
import MatchCalendar from './components/MatchCalendar';
import Auth from './components/Auth';

type ViewType = 'dashboard' | 'live-center' | 'match-calendar' | 'history';

const App: React.FC = () => {
  // Initialize state based on presence of configuration
  const [isSupabaseConfigured, setIsSupabaseConfigured] = useState(isSupabaseInitialized());
  
  // Application State
  const [user, setUser] = useState<User | null>(null);
  const [isAuthChecking, setIsAuthChecking] = useState(true);
  const [activeTab, setActiveTab] = useState<ViewType>('dashboard');
  const [leagueId, setLeagueId] = useState('');
  const [homeInput, setHomeInput] = useState('');
  const [awayInput, setAwayInput] = useState('');
  const [matchDate, setMatchDate] = useState('');
  const [depth, setDepth] = useState<AnalysisDepth>('standard');
  const [language, setLanguage] = useState<Language>('en');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<MatchAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<boolean>(false);
  const [showHomeDropdown, setShowHomeDropdown] = useState(false);
  const [showAwayDropdown, setShowAwayDropdown] = useState(false);
  const [showProfileMenu, setShowProfileMenu] = useState(false);
  
  const [liveScores, setLiveScores] = useState<LiveScoreData | null>(null);
  const [isSyncingScores, setIsSyncingScores] = useState(false);
  const [lastSyncTime, setLastSyncTime] = useState<Date | null>(null);
  const autoRefreshInterval = useRef<ReturnType<typeof setInterval> | null>(null);

  const t = TRANSLATIONS[language];

  // Auth Listener
  useEffect(() => {
    // We expect Supabase to be ready from the service defaults
    const supabase = getSupabase();
    setIsAuthChecking(true);
    
    // Initial session check
    const checkSession = async () => {
      try {
        const { data: { session } } = await supabase.auth.getSession();
        if (session?.user) {
          setUser({
            id: session.user.id,
            email: session.user.email || '',
            name: session.user.user_metadata?.full_name || session.user.email?.split('@')[0] || 'User',
            avatar: session.user.user_metadata?.avatar_url,
            provider: session.user.app_metadata?.provider === 'google' ? 'google' : 'email'
          });
        }
      } catch (err) {
        console.error("Session check error:", err);
      } finally {
        setIsAuthChecking(false);
      }
    };

    checkSession();

    // Listen for auth changes
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (session?.user) {
        setUser({
          id: session.user.id,
          email: session.user.email || '',
          name: session.user.user_metadata?.full_name || session.user.email?.split('@')[0] || 'User',
          avatar: session.user.user_metadata?.avatar_url,
          provider: session.user.app_metadata?.provider === 'google' ? 'google' : 'email'
        });
      } else {
        setUser(null);
      }
      
      if (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'SIGNED_OUT') {
        setIsAuthChecking(false);
      }
    });

    return () => subscription.unsubscribe();
  }, []);

  const handleAuthSuccess = (u: User) => {
    setUser(u);
  };

  const handleSignOut = async () => {
    try {
      const supabase = getSupabase();
      await supabase.auth.signOut();
      setUser(null);
      setShowProfileMenu(false);
    } catch (err) {
      console.error("Sign out error:", err);
    }
  };

  const handleSyncScores = useCallback(async () => {
    if (isSyncingScores) return;
    setIsSyncingScores(true);
    
    try {
      const data = await fetchLiveScores();
      
      // If the service returned a rate-limited response (isRateLimited flag)
      if (data?.isRateLimited) {
        console.warn("Live score service reached its quota. Maintaining current state.");
        // If we have no data at all yet, show the notice from the service
        if (!liveScores) {
          setLiveScores(data);
          setLastSyncTime(new Date());
        }
        // Otherwise, we just keep the previous valid data visible
      } else {
        setLiveScores(data);
        setLastSyncTime(new Date());
      }
      
      // In either case (success or rate limit), we clear the "hard" error state 
      // because the service function itself completed gracefully.
      setLiveError(false);
      
    } catch (err) {
      console.error("Failed to sync live scores:", err);
      // Only show the hard error state if we have absolutely no data to show
      if (!liveScores) {
        setLiveError(true);
      }
    } finally {
      setIsSyncingScores(false);
    }
  }, [isSyncingScores, liveScores]);

  const stopAutoRefresh = useCallback(() => {
    if (autoRefreshInterval.current) {
      clearInterval(autoRefreshInterval.current);
      autoRefreshInterval.current = null;
    }
  }, []);

  const startAutoRefresh = useCallback(() => {
    stopAutoRefresh();
    autoRefreshInterval.current = setInterval(() => {
      handleSyncScores();
    }, 180000); 
  }, [handleSyncScores, stopAutoRefresh]);

  useEffect(() => {
    handleSyncScores();
    const params = new URLSearchParams(window.location.search);
    const sharedData = params.get('report');
    if (sharedData) {
      try {
        const decoded = JSON.parse(decodeURIComponent(escape(atob(sharedData))));
        if (decoded && decoded.c) {
          setAnalysis({
            content: decoded.c,
            groundingSources: decoded.s,
            timestamp: decoded.t || new Date().toISOString()
          });
          setHomeInput(decoded.h || '');
          setAwayInput(decoded.a || '');
          setLeagueId(decoded.l || '');
          setActiveTab('dashboard');
        }
      } catch (e) {
        console.error("Failed to parse shared report", e);
      }
    }
    return () => stopAutoRefresh();
  }, [handleSyncScores, stopAutoRefresh]);

  useEffect(() => {
    if (activeTab === 'live-center') {
      startAutoRefresh();
    } else {
      stopAutoRefresh();
    }
  }, [activeTab, startAutoRefresh, stopAutoRefresh]);

  const handleReset = () => {
    setAnalysis(null);
    setActiveTab('dashboard');
    const url = new URL(window.location.href);
    url.searchParams.delete('report');
    window.history.pushState({}, '', url);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleAnalyze = async () => {
    const selectedLeagueObj = LEAGUES.find(l => l.id === leagueId);
    if (!selectedLeagueObj || !homeInput || !awayInput) return;
    setIsAnalyzing(true);
    setError(null);
    setAnalysis(null);
    setActiveTab('dashboard');
    try {
      const result = await generateMatchAnalysis(selectedLeagueObj, homeInput, awayInput, matchDate, depth, language);
      setAnalysis(result);
    } catch (err: any) {
      setError(err.message || 'An unexpected error occurred during analysis.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleTrendingSelect = (match: typeof TRENDING_MATCHES[0]) => {
    setLeagueId(match.leagueId);
    setHomeInput(match.home);
    setAwayInput(match.away);
    setActiveTab('dashboard');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const filterTeams = (query: string) => {
    if (query.length < 1) return [];
    return TEAMS_DATABASE.filter(t => 
      t.name.toLowerCase().includes(query.toLowerCase()) || 
      t.aliases.some(a => a.toLowerCase().includes(query.toLowerCase()))
    ).slice(0, 5);
  };

  const homeMatches = filterTeams(homeInput);
  const awayMatches = filterTeams(awayInput);
  const homeTeam = TEAMS_DATABASE.find(t => t.name === homeInput);
  const awayTeam = TEAMS_DATABASE.find(t => t.name === awayInput);

  if (isAuthChecking) {
    return (
      <div className="min-h-screen bg-background-dark flex items-center justify-center flex-col gap-4">
        <div className="size-16 border-4 border-slate-800 border-t-primary rounded-full animate-spin"></div>
        <p className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] animate-pulse">Establishing Secure Session...</p>
      </div>
    );
  }

  if (!user) {
    return <Auth onAuthSuccess={handleAuthSuccess} language={language} />;
  }

  return (
    <div className="flex flex-col min-h-screen bg-background-dark text-slate-100 overflow-x-hidden">
      <header className="sticky top-0 z-50 w-full border-b border-border-dark bg-background-dark/80 backdrop-blur-md px-6 py-3">
        <div className="max-w-[1600px] mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="size-8 bg-primary rounded flex items-center justify-center cursor-pointer shadow-lg shadow-primary/20" onClick={handleReset}>
              <span className="material-symbols-outlined text-white text-xl">analytics</span>
            </div>
            <h2 className="text-white text-xl font-black tracking-tight cursor-pointer hidden sm:block" onClick={handleReset}>
              FootyAnalytics <span className="text-primary font-medium uppercase text-[10px] tracking-widest ml-1 bg-primary/10 px-1.5 py-0.5 rounded">Pro</span>
            </h2>
          </div>
          <div className="flex items-center gap-2 sm:gap-4">
            <div className="relative group">
              <button className="bg-surface-dark border border-border-dark h-9 px-3 rounded-lg flex items-center gap-2 hover:border-primary transition-all text-xs font-bold text-slate-300">
                <span className="material-symbols-outlined text-[16px]">language</span>
                <span className="uppercase">{language}</span>
              </button>
              <div className="absolute top-full right-0 mt-2 w-32 bg-surface-dark border border-border-dark rounded-xl shadow-2xl overflow-hidden opacity-0 invisible group-hover:opacity-100 group-hover:visible transition-all z-[60]">
                {(['en', 'bg', 'de'] as Language[]).map(lang => (
                  <button key={lang} onClick={() => setLanguage(lang)} className={`w-full text-left px-4 py-2.5 text-xs font-bold uppercase transition-colors hover:bg-primary hover:text-white ${language === lang ? 'text-primary' : 'text-slate-400'}`}>
                    {lang === 'en' ? 'English' : lang === 'bg' ? 'Български' : 'Deutsch'}
                  </button>
                ))}
              </div>
            </div>
            <button className="hidden md:flex min-w-[100px] items-center justify-center rounded-lg h-9 px-4 bg-primary text-white text-xs font-bold uppercase tracking-wider hover:bg-blue-700 transition-all shadow-md active:scale-95">{t.upgrade}</button>
            <div className="flex items-center gap-2">
              <button onClick={() => setActiveTab('live-center')} className={`size-9 rounded-full border flex items-center justify-center transition-all group ${activeTab === 'live-center' ? 'bg-primary border-primary shadow-lg shadow-primary/30' : 'bg-surface-dark border-border-dark hover:border-primary'}`} title={t.liveCenter}>
                <span className={`material-symbols-outlined text-[20px] transition-colors ${activeTab === 'live-center' ? 'text-white' : 'text-slate-400 group-hover:text-primary'}`}>podium</span>
              </button>
              <button onClick={() => setActiveTab('match-calendar')} className={`size-9 rounded-full border flex items-center justify-center transition-all group ${activeTab === 'match-calendar' ? 'bg-primary border-primary shadow-lg shadow-primary/30' : 'bg-surface-dark border-border-dark hover:border-primary'}`} title={t.matchCalendar}>
                <span className={`material-symbols-outlined text-[20px] transition-colors ${activeTab === 'match-calendar' ? 'text-white' : 'text-slate-400 group-hover:text-primary'}`}>calendar_month</span>
              </button>
            </div>
            <div className="relative">
              <button onClick={() => setShowProfileMenu(!showProfileMenu)} className="size-9 rounded-full border border-border-dark bg-surface-dark flex items-center justify-center overflow-hidden hover:border-primary transition-all active:scale-95 shadow-lg">
                {user.avatar ? <img src={user.avatar} className="size-full object-cover" alt={user.name} /> : <span className="material-symbols-outlined text-slate-400">person</span>}
              </button>
              {showProfileMenu && (
                <div className="absolute top-full right-0 mt-3 w-56 bg-surface-dark border border-border-dark rounded-[1.5rem] shadow-2xl overflow-hidden z-[100] animate-in fade-in slide-in-from-top-2 duration-200">
                  <div className="p-5 border-b border-border-dark bg-background-dark/30">
                    <p className="text-xs font-black text-white truncate">{user.name}</p>
                    <p className="text-[10px] text-slate-500 font-medium truncate">{user.email}</p>
                  </div>
                  <div className="p-2">
                    <button onClick={handleSignOut} className="w-full flex items-center gap-3 px-4 py-3 rounded-xl text-xs font-bold text-red-400 hover:bg-red-500/10 transition-colors">
                      <span className="material-symbols-outlined text-sm">logout</span>
                      {t.signOut}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>
      <div className="flex flex-1 max-w-[1600px] mx-auto w-full relative">
        <aside className="w-64 border-r border-border-dark hidden xl:flex flex-col py-8 px-4 gap-8 shrink-0 h-[calc(100vh-65px)] sticky top-[65px]">
          <nav className="space-y-1">
            <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest px-3 mb-2">{t.mainMenu}</p>
            <button onClick={() => setActiveTab('dashboard')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'dashboard' ? 'bg-surface-dark text-white border-l-4 border-primary shadow-sm' : 'text-slate-400 hover:bg-surface-dark hover:text-white'}`}>
              <span className="material-symbols-outlined text-[20px]">dashboard</span>
              <p className="text-sm font-semibold">{t.dashboard}</p>
            </button>
            <button onClick={() => setActiveTab('live-center')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'live-center' ? 'bg-surface-dark text-white border-l-4 border-primary shadow-sm' : 'text-slate-400 hover:bg-surface-dark hover:text-white'}`}>
              <span className="material-symbols-outlined text-[20px]">podium</span>
              <p className="text-sm font-semibold">{t.liveCenter}</p>
            </button>
            <button onClick={() => setActiveTab('match-calendar')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'match-calendar' ? 'bg-surface-dark text-white border-l-4 border-primary shadow-sm' : 'text-slate-400 hover:bg-surface-dark hover:text-white'}`}>
              <span className="material-symbols-outlined text-[20px]">calendar_month</span>
              <p className="text-sm font-semibold">{t.matchCalendar}</p>
            </button>
            <button onClick={() => setActiveTab('history')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl transition-all ${activeTab === 'history' ? 'bg-surface-dark text-white border-l-4 border-primary shadow-sm' : 'text-slate-400 hover:bg-surface-dark hover:text-white'}`}>
              <span className="material-symbols-outlined text-[20px]">history</span>
              <p className="text-sm font-semibold">{t.history}</p>
            </button>
          </nav>
          {activeTab === 'dashboard' && !analysis && !isAnalyzing && (
            <div className="space-y-1">
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-widest px-3 mb-2">{t.analysisDepth}</p>
              <div className="bg-surface-dark rounded-2xl p-2.5 space-y-1.5 border border-border-dark/30 shadow-inner">
                {(['quick', 'standard', 'comprehensive'] as AnalysisDepth[]).map((d) => (
                  <button key={d} onClick={() => setDepth(d)} className={`w-full text-left flex items-center gap-2.5 px-3 py-2.5 rounded-xl text-[11px] font-bold transition-all uppercase tracking-wider ${depth === d ? 'bg-primary text-white shadow-md' : 'text-slate-500 hover:bg-border-dark hover:text-slate-300'}`}>
                    <span className="material-symbols-outlined text-[18px]">{d === 'quick' ? 'bolt' : d === 'standard' ? 'tune' : 'insights'}</span>
                    {d}
                  </button>
                ))}
              </div>
            </div>
          )}
          <div className="mt-auto bg-gradient-to-br from-primary/80 to-blue-900 rounded-2xl p-6 relative overflow-hidden border border-white/10 group">
             <div className="absolute top-0 right-0 p-2 opacity-10 rotate-12 group-hover:rotate-45 transition-transform duration-1000"><span className="material-symbols-outlined text-6xl">verified_user</span></div>
             <h4 className="text-white font-black text-lg leading-tight relative z-10">Data Accuracy</h4>
             <p className="text-blue-100 text-[10px] mt-2 relative z-10 leading-relaxed opacity-80">Our engine cross-references real-time news via Google Search Grounding for unmatched precision.</p>
          </div>
        </aside>
        <main className="flex-1 min-w-0 p-4 md:p-8 lg:p-12 space-y-10 overflow-y-auto">
          {activeTab === 'dashboard' && (
            <>
              {!analysis && !isAnalyzing ? (
                <div className="max-w-4xl mx-auto space-y-10 animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <div className="space-y-3">
                    <h1 className="text-white text-4xl md:text-5xl font-black tracking-tight leading-none">{t.heroTitle}</h1>
                    <p className="text-slate-400 text-lg">{t.heroSubtitle}</p>
                  </div>
                  <div className="bg-surface-dark border border-border-dark rounded-[2rem] p-6 md:p-10 shadow-2xl relative overflow-hidden">
                    <div className="absolute -top-32 -right-32 w-80 h-80 bg-primary/10 rounded-full blur-[100px] pointer-events-none"></div>
                    <div className="absolute -bottom-32 -left-32 w-80 h-80 bg-blue-500/5 rounded-full blur-[100px] pointer-events-none"></div>
                    <div className="grid grid-cols-1 gap-8 relative z-10">
                      <div className="space-y-3">
                        <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] ml-1">{t.competition}</label>
                        <div className="relative">
                          <select value={leagueId} onChange={(e) => setLeagueId(e.target.value)} className="w-full bg-background-dark/50 border-border-dark text-white rounded-2xl px-5 py-4 focus:ring-2 focus:ring-primary focus:border-primary transition-all appearance-none cursor-pointer font-bold">
                            <option value="">Select a competition...</option>
                            {LEAGUES.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
                          </select>
                          <span className="material-symbols-outlined absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none text-slate-500">expand_more</span>
                        </div>
                      </div>
                      <div className="flex flex-col md:flex-row items-stretch md:items-center gap-4">
                        <div className="flex-1 space-y-3 relative">
                          <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] ml-1">{t.homeTeam}</label>
                          <div className="relative">
                            <input type="text" placeholder="e.g. Manchester City" value={homeInput} onChange={(e) => { setHomeInput(e.target.value); setShowHomeDropdown(true); }} onFocus={() => setShowHomeDropdown(true)} className="w-full bg-background-dark/50 border-border-dark text-white rounded-2xl px-5 py-4 focus:ring-2 focus:ring-primary focus:border-primary transition-all font-bold placeholder:text-slate-700" />
                            {showHomeDropdown && homeMatches.length > 0 && (
                              <div className="absolute top-full left-0 right-0 bg-surface-dark border border-border-dark rounded-2xl mt-3 overflow-hidden z-[70] shadow-2xl animate-in fade-in slide-in-from-top-2 duration-200">
                                {homeMatches.map(t => (
                                  <button key={t.name} onClick={() => { setHomeInput(t.name); setShowHomeDropdown(false); }} className="w-full text-left px-5 py-4 hover:bg-primary/20 flex items-center gap-4 text-sm font-bold border-b border-border-dark last:border-0"><img src={t.logo} className="size-6 object-contain" alt={t.name} /><span>{t.name}</span></button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="size-12 rounded-full bg-border-dark flex items-center justify-center shrink-0 self-center border-[6px] border-surface-dark shadow-lg"><span className="text-[10px] font-black italic text-slate-400">VS</span></div>
                        <div className="flex-1 space-y-3 relative">
                          <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] ml-1">{t.awayTeam}</label>
                          <div className="relative">
                            <input type="text" placeholder="e.g. Arsenal" value={awayInput} onChange={(e) => { setAwayInput(e.target.value); setShowAwayDropdown(true); }} onFocus={() => setShowAwayDropdown(true)} className="w-full bg-background-dark/50 border-border-dark text-white rounded-2xl px-5 py-4 focus:ring-2 focus:ring-primary focus:border-primary transition-all font-bold placeholder:text-slate-700" />
                            {showAwayDropdown && awayMatches.length > 0 && (
                              <div className="absolute top-full left-0 right-0 bg-surface-dark border border-border-dark rounded-2xl mt-3 overflow-hidden z-[70] shadow-2xl animate-in fade-in slide-in-from-top-2 duration-200">
                                {awayMatches.map(t => (
                                  <button key={t.name} onClick={() => { setAwayInput(t.name); setShowAwayDropdown(false); }} className="w-full text-left px-5 py-4 hover:bg-primary/20 flex items-center gap-4 text-sm font-bold border-b border-border-dark last:border-0"><img src={t.logo} className="size-6 object-contain" alt={t.name} /><span>{t.name}</span></button>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                      <div className="flex flex-col lg:flex-row gap-6">
                        <div className="flex-1 space-y-3">
                           <label className="text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] ml-1">{t.matchDate}</label>
                           <input type="date" value={matchDate} onChange={(e) => setMatchDate(e.target.value)} className="w-full bg-background-dark/50 border-border-dark text-white rounded-2xl px-5 py-4 focus:ring-2 focus:ring-primary focus:border-primary transition-all font-bold" />
                        </div>
                        <div className="flex-1 flex items-end">
                          <button onClick={handleAnalyze} disabled={!leagueId || !homeInput || !awayInput || isAnalyzing} className="w-full h-[60px] bg-primary text-white font-black rounded-2xl hover:bg-blue-700 transition-all disabled:opacity-30 disabled:cursor-not-allowed shadow-xl shadow-primary/30 flex items-center justify-center gap-3 active:scale-95 group"><span className="material-symbols-outlined group-hover:animate-bounce">analytics</span>{t.analyzeBtn.toUpperCase()}</button>
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-6">
                    <div className="flex items-center justify-between">
                      <h3 className="font-black text-xl text-white tracking-tight">{t.trending}</h3>
                      <button className="text-[11px] font-black text-primary uppercase tracking-widest hover:underline">{t.viewAll}</button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
                      {TRENDING_MATCHES.map((m, idx) => (
                        <button key={idx} onClick={() => handleTrendingSelect(m)} className="text-left p-5 bg-surface-dark border border-border-dark rounded-2xl hover:border-primary/50 transition-all group relative overflow-hidden shadow-lg active:scale-[0.98]">
                          <div className="absolute -top-4 -right-4 size-16 bg-primary/5 rounded-full -z-0"></div>
                          <div className="flex justify-between items-center mb-4 relative z-10"><span className="text-[10px] font-black text-slate-500 uppercase tracking-widest">{LEAGUES.find(l => l.id === m.leagueId)?.acronym}</span><span className={`text-[9px] font-black px-2 py-0.5 rounded-full uppercase tracking-tighter ${m.type === 'Featured' ? 'bg-green-500/10 text-green-500' : 'bg-blue-500/10 text-blue-500'}`}>{m.type}</span></div>
                          <div className="flex items-center justify-between text-sm font-black text-white group-hover:text-primary transition-colors relative z-10"><span>{m.home}</span><span className="text-slate-600 font-medium italic px-2">v</span><span>{m.away}</span></div>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : isAnalyzing ? (
                <div className="max-w-4xl mx-auto flex flex-col items-center justify-center py-24 space-y-8 animate-in fade-in duration-500">
                  <div className="relative size-32">
                    <div className="absolute inset-0 border-8 border-primary/20 rounded-full"></div>
                    <div className="absolute inset-0 border-8 border-primary border-t-transparent rounded-full animate-spin"></div>
                    <div className="absolute inset-4 border-4 border-blue-400/10 rounded-full animate-pulse"></div>
                    <div className="absolute inset-0 flex items-center justify-center"><span className="material-symbols-outlined text-primary text-4xl animate-bounce">search</span></div>
                  </div>
                  <div className="text-center space-y-3"><h2 className="text-3xl font-black text-white tracking-tight">{t.analyzing}</h2><p className="text-slate-400 max-w-sm mx-auto leading-relaxed">{t.analyzingSub}</p></div>
                </div>
              ) : analysis ? (
                <div className="max-w-5xl mx-auto space-y-10 pb-24">
                  <div className="flex items-center justify-between"><button onClick={handleReset} className="flex items-center gap-2 text-slate-500 hover:text-white transition-all text-sm font-bold group"><span className="material-symbols-outlined text-sm group-hover:-translate-x-1 transition-transform">arrow_back</span>{t.back}</button></div>
                  <AnalysisResult analysis={analysis} homeTeam={homeTeam} awayTeam={awayTeam} onReset={handleReset} language={language} />
                </div>
              ) : error ? (
                <div className="max-w-2xl mx-auto bg-red-950/20 border border-red-500/30 p-10 rounded-3xl flex flex-col items-center gap-6 shadow-2xl animate-in zoom-in-95 duration-300">
                  <div className="size-20 bg-red-500/10 rounded-full flex items-center justify-center"><span className="material-symbols-outlined text-5xl text-red-500">error</span></div>
                  <div className="text-center space-y-2"><h3 className="text-2xl font-black text-white">Analysis Interrupted</h3><p className="text-slate-400 leading-relaxed">{error}</p></div>
                  <button onClick={() => { setError(null); handleAnalyze(); }} className="bg-red-500 text-white font-black py-4 px-10 rounded-2xl hover:bg-red-600 transition-all shadow-xl shadow-red-500/20 active:scale-95">Retry Analysis</button>
                </div>
              ) : null}
            </>
          )}
          {activeTab === 'live-center' && (
            <div className="max-w-5xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-6 duration-700">
              <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
                <div className="space-y-3"><h1 className="text-white text-5xl font-black tracking-tighter">{t.liveTitle}</h1><p className="text-slate-400 text-lg">{t.liveSubtitle}</p></div>
                {lastSyncTime && <div className="flex items-center gap-2 text-[10px] font-black text-slate-500 uppercase tracking-[0.2em] bg-surface-dark px-5 py-2.5 rounded-full border border-border-dark shadow-sm"><span className="material-symbols-outlined text-xs text-primary animate-pulse">schedule</span>{t.lastUpdated}: {lastSyncTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>}
              </div>
              <div className="bg-surface-dark border border-border-dark rounded-[2.5rem] p-6 md:p-10 min-h-[600px] shadow-2xl relative overflow-hidden">
                <div className="absolute top-0 left-0 w-full h-1.5 bg-background-dark/50"><div className={`h-full bg-primary transition-all duration-[180000ms] linear ${!isSyncingScores ? 'w-full' : 'w-0'}`} key={lastSyncTime?.getTime()}></div></div>
                {liveError && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-background-dark/80 backdrop-blur-sm p-8 text-center animate-in fade-in">
                    <span className="material-symbols-outlined text-5xl text-red-500 mb-4">cloud_off</span>
                    <h3 className="text-xl font-bold text-white mb-2">Sync Connection Error</h3>
                    <p className="text-slate-400 max-w-sm mb-6">Our servers are having trouble retrieving the latest scores. Please try again in a few moments.</p>
                    <button onClick={handleSyncScores} className="bg-primary text-white font-black py-3 px-8 rounded-xl hover:bg-blue-700 transition-all active:scale-95 flex items-center gap-2"><span className="material-symbols-outlined">refresh</span>Retry Sync</button>
                  </div>
                )}
                <LiveScoreTicker data={liveScores} isLoading={isSyncingScores} onRefresh={handleSyncScores} language={language} />
              </div>
            </div>
          )}
          {activeTab === 'match-calendar' && <MatchCalendar language={language} />}
          {activeTab === 'history' && (
            <div className="max-w-4xl mx-auto flex flex-col items-center justify-center py-40 space-y-8 animate-in fade-in duration-1000">
               <div className="size-32 bg-surface-dark rounded-full border border-border-dark flex items-center justify-center shadow-2xl"><span className="material-symbols-outlined text-6xl text-slate-700">history</span></div>
               <div className="text-center space-y-2"><h2 className="text-2xl font-black text-white tracking-tight">{t.historyTitle}</h2><p className="text-slate-500 max-w-xs mx-auto leading-relaxed">{t.historySub}</p></div>
               <button onClick={() => setActiveTab('dashboard')} className="text-xs font-black text-primary uppercase tracking-[0.2em] border-b border-primary/30 pb-1 hover:border-primary transition-all">Start Analyzing</button>
            </div>
          )}
        </main>
      </div>
      <footer className="w-full py-8 border-t border-border-dark/30 text-center"><p className="text-[10px] font-bold text-slate-600 uppercase tracking-[0.5em]">Powered by Gemini 3 Pro & Google Search</p></footer>
    </div>
  );
};

export default App;