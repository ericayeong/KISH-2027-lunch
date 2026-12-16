import React, { useState, useEffect, useMemo } from 'react';
import { ref, onValue, set } from 'firebase/database';
import { db } from './firebase';
import {
  Trophy, Users, Play, CheckCircle2, RotateCcw, Plus, Minus,
  Monitor, Smartphone, Settings, Award, Wifi, Shuffle, ShieldAlert, Download, Undo2
} from 'lucide-react';

const SPORTS = [
  { id: 'badminton', name: '배드민턴', defaultScore: 15, unit: '점' },
  { id: 'tabletennis', name: '탁구', defaultScore: 11, unit: '점' },
  { id: 'basketball', name: '농구 (3x3)', defaultScore: 15, unit: '점' },
  { id: 'newsports', name: '피구 / 뉴스포츠', defaultScore: 10, unit: '점' },
];

export default function App() {
  const [tournamentCode, setTournamentCode] = useState('PE2026');
  const [selectedSport, setSelectedSport] = useState('badminton');
  const [activeTab, setActiveTab] = useState('dashboard'); // dashboard | court1..4 | setup
  const [syncStatus, setSyncStatus] = useState('connecting');

  // 대회 데이터 상태
  const [data, setData] = useState(null);

  // 설정 폼 상태
  const [matchType, setMatchType] = useState('single'); // single | double
  const [targetScore, setTargetScore] = useState(15);
  const [deuceRule, setDeuceRule] = useState(true);
  const [teamInput, setTeamInput] = useState(
    '1팀\n2팀\n3팀\n4팀\n5팀\n6팀\n7팀\n8팀'
  );

  const currentSportObj = SPORTS.find((s) => s.id === selectedSport) || SPORTS[0];

  // Firebase 실시간 구독
  useEffect(() => {
    const cleanCode = tournamentCode.trim() || 'PE2026';
    const dataRef = ref(db, `tournaments/${cleanCode}/${selectedSport}`);
    setSyncStatus('connecting');

    const unsubscribe = onValue(
      dataRef,
      (snapshot) => {
        const val = snapshot.val();
        setData(val);
        setSyncStatus('connected');
      },
      (error) => {
        console.error(error);
        setSyncStatus('error');
      }
    );

    return () => unsubscribe();
  }, [tournamentCode, selectedSport]);

  // Firebase 저장 헬퍼
  const saveTournamentData = (newData) => {
    const cleanCode = tournamentCode.trim() || 'PE2026';
    const dataRef = ref(db, `tournaments/${cleanCode}/${selectedSport}`);
    set(dataRef, newData);
  };

  // CSV(엑셀) 파일 내보내기
  const handleExportCSV = () => {
    if (!data || !data.matches) {
      alert('내보낼 경기 데이터가 없습니다.');
      return;
    }

    const sortedMatches = Object.values(data.matches).sort(
      (a, b) => a.matchNumber - b.matchNumber
    );

    const statusLabel = {
      pending: '대기',
      playing: '진행중',
      finished: '종료',
    };

    const headers = [
      '대회코드',
      '종목',
      '경기번호',
      '라운드',
      '배정코트',
      '팀A',
      '팀A점수',
      '팀B',
      '팀B점수',
      '승자',
      '상태',
    ];

    const escapeCSV = (val) => {
      const str = val === null || val === undefined ? '' : String(val);
      return `"${str.replace(/"/g, '""')}"`;
    };

    const rows = sortedMatches.map((m) => [
      tournamentCode.trim() || 'PE2026',
      currentSportObj.name,
      m.matchNumber,
      `${m.round}라운드`,
      m.court ? `${m.court}코트` : '-',
      m.teamA,
      m.teamB === 'BYE' ? '-' : m.scoreA,
      m.teamB,
      m.teamB === 'BYE' ? '-' : m.scoreB,
      m.winner || '-',
      statusLabel[m.status] || m.status,
    ]);

    const csvContent =
      '\uFEFF' +
      [headers, ...rows]
        .map((row) => row.map(escapeCSV).join(','))
        .join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStr = new Date().toISOString().slice(0, 10);

    link.href = url;
    link.setAttribute(
      'download',
      `${tournamentCode.trim() || 'PE2026'}_${currentSportObj.name}_경기결과_${dateStr}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  // 토너먼트 브래킷 생성 로직 (최대 32팀, 자동 부전승 처리)
  const handleCreateTournament = () => {
    const lines = teamInput
      .split('\n')
      .map((t) => t.trim())
      .filter((t) => t.length > 0)
      .slice(0, 32);

    if (lines.length < 2) {
      alert('최소 2팀 이상 입력해 주세요.');
      return;
    }

    let bracketSize = 2;
    while (bracketSize < lines.length) {
      bracketSize *= 2;
    }

    const totalRounds = Math.log2(bracketSize);
    const paddedTeams = [...lines];
    while (paddedTeams.length < bracketSize) {
      paddedTeams.push('BYE');
    }

    const matches = {};
    let matchCounter = 1;

    // 1라운드 매치 생성
    const round1Count = bracketSize / 2;
    for (let i = 0; i < round1Count; i++) {
      const id = `R1_M${i + 1}`;
      const teamA = paddedTeams[i * 2];
      const teamB = paddedTeams[i * 2 + 1];
      const isBye = teamA === 'BYE' || teamB === 'BYE';
      const autoWinner = isBye ? (teamA === 'BYE' ? teamB : teamA) : null;

      matches[id] = {
        id,
        matchNumber: matchCounter++,
        round: 1,
        indexInRound: i,
        teamA,
        teamB,
        scoreA: 0,
        scoreB: 0,
        status: isBye ? 'finished' : 'pending',
        winner: autoWinner,
        court: null,
        lastCourt: null,
        finishedAt: null,
        nextMatchId: totalRounds > 1 ? `R2_M${Math.floor(i / 2) + 1}` : null,
        nextSlot: i % 2 === 0 ? 'teamA' : 'teamB',
      };
    }

    // 2라운드 이상 빈 슬롯 생성
    for (let r = 2; r <= totalRounds; r++) {
      const countInRound = bracketSize / Math.pow(2, r);
      for (let i = 0; i < countInRound; i++) {
        const id = `R${r}_M${i + 1}`;
        matches[id] = {
          id,
          matchNumber: matchCounter++,
          round: r,
          indexInRound: i,
          teamA: 'TBD',
          teamB: 'TBD',
          scoreA: 0,
          scoreB: 0,
          status: 'pending',
          winner: null,
          court: null,
          lastCourt: null,
          finishedAt: null,
          nextMatchId: r < totalRounds ? `R${r + 1}_M${Math.floor(i / 2) + 1}` : null,
          nextSlot: i % 2 === 0 ? 'teamA' : 'teamB',
        };
      }
    }

    // 1라운드 부전승 승자 2라운드로 즉시 진출 반영
    Object.values(matches).forEach((m) => {
      if (m.round === 1 && m.status === 'finished' && m.winner && m.nextMatchId) {
        matches[m.nextMatchId][m.nextSlot] = m.winner;
      }
    });

    // 1~4번 코트에 진행 가능한 경기 자동 배정
    const courts = { 1: null, 2: null, 3: null, 4: null };
    const readyMatches = Object.values(matches)
      .filter((m) => m.status === 'pending' && m.teamA !== 'TBD' && m.teamB !== 'TBD')
      .sort((a, b) => a.matchNumber - b.matchNumber);

    for (let c = 1; c <= 4; c++) {
      if (readyMatches.length > 0) {
        const nextM = readyMatches.shift();
        nextM.status = 'playing';
        nextM.court = c;
        courts[c] = nextM.id;
      }
    }

    const newTournament = {
      config: {
        matchType,
        targetScore: Number(targetScore) || 15,
        deuceRule,
        totalRounds,
        bracketSize,
      },
      matches,
      courts,
      updatedAt: Date.now(),
    };

    saveTournamentData(newTournament);
    setActiveTab('dashboard');
  };

  // 팀 순서 무작위 섞기
  const handleShuffleTeams = () => {
    const lines = teamInput
      .split('\n')
      .map((t) => t.trim())
      .filter((t) => t.length > 0);
    for (let i = lines.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [lines[i], lines[j]] = [lines[j], lines[i]];
    }
    setTeamInput(lines.join('\n'));
  };

  // 점수 변경 (+1 / -1)
  const updateScore = (matchId, side, delta) => {
    if (!data || !data.matches || !data.matches[matchId]) return;
    const updated = JSON.parse(JSON.stringify(data));
    const m = updated.matches[matchId];
    if (side === 'A') {
      m.scoreA = Math.max(0, (m.scoreA || 0) + delta);
    } else {
      m.scoreB = Math.max(0, (m.scoreB || 0) + delta);
    }
    updated.updatedAt = Date.now();
    saveTournamentData(updated);
  };

  // 경기 종료 및 다음 라운드 진출 + 빈 코트 자동 배정
  const finishMatch = (courtNum, matchId) => {
    if (!data || !data.matches || !data.matches[matchId]) return;
    const m = data.matches[matchId];

    if (m.scoreA === m.scoreB) {
      alert('동점 상태에서는 경기를 종료할 수 없습니다.');
      return;
    }

    const winnerName = m.scoreA > m.scoreB ? m.teamA : m.teamB;
    if (!window.confirm(`[${winnerName}] 승리로 경기를 종료하고 다음 대진표에 반영할까요?`)) {
      return;
    }

    const updated = JSON.parse(JSON.stringify(data));
    const targetMatch = updated.matches[matchId];
    targetMatch.status = 'finished';
    targetMatch.winner = winnerName;
    targetMatch.lastCourt = courtNum;
    targetMatch.finishedAt = Date.now();
    targetMatch.court = null;

    if (targetMatch.nextMatchId && updated.matches[targetMatch.nextMatchId]) {
      updated.matches[targetMatch.nextMatchId][targetMatch.nextSlot] = winnerName;
    }

    updated.courts[courtNum] = null;

    const nextReady = Object.values(updated.matches)
      .filter((item) => item.status === 'pending' && item.teamA !== 'TBD' && item.teamB !== 'TBD')
      .sort((a, b) => a.matchNumber - b.matchNumber)[0];

    if (nextReady) {
      nextReady.status = 'playing';
      nextReady.court = courtNum;
      updated.courts[courtNum] = nextReady.id;
    }

    updated.updatedAt = Date.now();
    saveTournamentData(updated);
  };

  // 종료된 경기를 누적 점수 그대로 다시 진행 중으로 되돌리기
  const undoFinishMatch = (courtNum, matchId) => {
    if (!data || !data.matches || !data.matches[matchId]) return;
    const target = data.matches[matchId];

    if (target.status !== 'finished' || target.teamB === 'BYE') return;

    // 다음 라운드 경기가 이미 시작되었거나 종료되었으면 복구 차단
    if (target.nextMatchId && data.matches[target.nextMatchId]) {
      const nextM = data.matches[target.nextMatchId];
      if (nextM.status !== 'pending' || (nextM.scoreA || 0) > 0 || (nextM.scoreB || 0) > 0) {
        alert('다음 라운드 경기가 이미 시작되어 이전 경기를 되돌릴 수 없습니다.');
        return;
      }
    }

    const currentCourtMatchId = data.courts?.[courtNum];
    const currentCourtMatch = currentCourtMatchId ? data.matches[currentCourtMatchId] : null;
    if (
      currentCourtMatch &&
      ((currentCourtMatch.scoreA || 0) > 0 || (currentCourtMatch.scoreB || 0) > 0)
    ) {
      if (
        !window.confirm(
          `현재 ${courtNum}코트에 새로 배정된 [#${currentCourtMatch.matchNumber} ${currentCourtMatch.teamA} vs ${currentCourtMatch.teamB}] 경기에 점수가 입력되어 있습니다.\n그래도 그 경기를 대기로 돌리고 이전 경기를 복구할까요?`
        )
      ) {
        return;
      }
    } else if (
      !window.confirm(
        `경기 #${target.matchNumber} (${target.teamA} ${target.scoreA} : ${target.scoreB} ${target.teamB})의 종료를 취소하고 누적 점수를 유지한 채 다시 진행할까요?`
      )
    ) {
      return;
    }

    const updated = JSON.parse(JSON.stringify(data));
    const m = updated.matches[matchId];

    // 다음 라운드 대진표에 들어갔던 승자 이름 원상복구
    if (m.nextMatchId && updated.matches[m.nextMatchId]) {
      updated.matches[m.nextMatchId][m.nextSlot] = 'TBD';
    }

    // 현재 코트에 다른 경기가 올라와 있다면 다시 대기 상태로 전환
    const occupyingId = updated.courts?.[courtNum];
    if (occupyingId && occupyingId !== matchId && updated.matches[occupyingId]) {
      updated.matches[occupyingId].status = 'pending';
      updated.matches[occupyingId].court = null;
    }

    // 점수는 그대로 두고 상태와 코트 배정만 복구
    m.status = 'playing';
    m.winner = null;
    m.court = courtNum;
    m.finishedAt = null;
    updated.courts[courtNum] = matchId;

    updated.updatedAt = Date.now();
    saveTournamentData(updated);
  };

  // 대기 경기를 수동으로 특정 코트에 배정
  const assignMatchToCourt = (courtNum, matchId) => {
    if (!data) return;
    const updated = JSON.parse(JSON.stringify(data));
    const prevMatchId = updated.courts[courtNum];
    if (prevMatchId && updated.matches[prevMatchId]) {
      updated.matches[prevMatchId].status = 'pending';
      updated.matches[prevMatchId].court = null;
    }
    updated.matches[matchId].status = 'playing';
    updated.matches[matchId].court = courtNum;
    updated.courts[courtNum] = matchId;
    updated.updatedAt = Date.now();
    saveTournamentData(updated);
  };

  // 라운드별 매치 그룹화
  const roundsList = useMemo(() => {
    if (!data || !data.matches) return [];
    const totalRounds = data.config?.totalRounds || 1;
    const grouped = [];
    for (let r = 1; r <= totalRounds; r++) {
      const roundMatches = Object.values(data.matches)
        .filter((m) => m.round === r)
        .sort((a, b) => a.indexInRound - b.indexInRound);
      grouped.push({ round: r, matches: roundMatches });
    }
    return grouped;
  }, [data]);

  const pendingMatches = useMemo(() => {
    if (!data || !data.matches) return [];
    return Object.values(data.matches)
      .filter((m) => m.status === 'pending' && m.teamA !== 'TBD' && m.teamB !== 'TBD')
      .sort((a, b) => a.matchNumber - b.matchNumber);
  }, [data]);

  const champion = useMemo(() => {
    if (!data || !data.matches || !data.config) return null;
    const finalMatch = data.matches[`R${data.config.totalRounds}_M1`];
    return finalMatch?.status === 'finished' ? finalMatch.winner : null;
  }, [data]);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 font-sans">
      {/* 상단 헤더 & 종목 탭 */}
      <header className="bg-slate-900 text-white shadow-md">
        <div className="max-w-7xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Trophy className="w-7 h-7 text-amber-400" />
            <div>
              <h1 className="text-lg font-bold tracking-tight">체육 수업·대회 실시간 운영 시스템</h1>
              <p className="text-xs text-slate-400">4코트 실시간 심판 연동 & 자동 토너먼트 대진표</p>
            </div>
          </div>

          {/* 대회 코드 및 동기화 상태 */}
          <div className="flex items-center gap-2 bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-700">
            <Wifi
              className={`w-4 h-4 ${
                syncStatus === 'connected'
                  ? 'text-emerald-400'
                  : syncStatus === 'error'
                  ? 'text-rose-400'
                  : 'text-amber-400 animate-pulse'
              }`}
            />
            <span className="text-xs text-slate-300">대회코드:</span>
            <input
              type="text"
              value={tournamentCode}
              onChange={(e) => setTournamentCode(e.target.value.toUpperCase())}
              className="w-24 bg-slate-950 text-amber-300 font-mono font-bold text-sm px-2 py-0.5 rounded border border-slate-600 focus:outline-none focus:border-amber-400"
              placeholder="PE2026"
            />
          </div>
        </div>

        {/* 종목 선택 바 */}
        <div className="bg-slate-800 border-t border-slate-700">
          <div className="max-w-7xl mx-auto px-4 flex gap-1 overflow-x-auto py-1.5">
            {SPORTS.map((sport) => (
              <button
                key={sport.id}
                onClick={() => {
                  setSelectedSport(sport.id);
                  setTargetScore(sport.defaultScore);
                }}
                className={`px-3.5 py-1.5 rounded-md text-sm font-semibold whitespace-nowrap transition ${
                  selectedSport === sport.id
                    ? 'bg-emerald-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:bg-slate-700'
                }`}
              >
                {sport.name}
              </button>
            ))}
          </div>
        </div>
      </header>

      {/* 모드 전환 내비게이션 */}
      <nav className="bg-white border-b border-slate-200 sticky top-0 z-20 shadow-sm">
        <div className="max-w-7xl mx-auto px-4 flex gap-1.5 overflow-x-auto py-2">
          <button
            onClick={() => setActiveTab('dashboard')}
            className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold whitespace-nowrap transition ${
              activeTab === 'dashboard'
                ? 'bg-slate-900 text-white'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Monitor className="w-4 h-4" />
            종합 상황판 & 대진표
          </button>

          {[1, 2, 3, 4].map((courtNum) => (
            <button
              key={courtNum}
              onClick={() => setActiveTab(`court${courtNum}`)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-bold whitespace-nowrap transition ${
                activeTab === `court${courtNum}`
                  ? 'bg-blue-600 text-white shadow'
                  : 'bg-blue-50 text-blue-800 hover:bg-blue-100'
              }`}
            >
              <Smartphone className="w-4 h-4" />
              {courtNum}코트 심판
            </button>
          ))}

          <div className="flex items-center gap-1.5 ml-auto">
            {data && (
              <button
                onClick={handleExportCSV}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-bold whitespace-nowrap bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition"
                title="현재 대회 경기 결과를 엑셀(CSV) 파일로 저장합니다"
              >
                <Download className="w-4 h-4" />
                결과 CSV 저장
              </button>
            )}

            <button
              onClick={() => setActiveTab('setup')}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-bold whitespace-nowrap transition ${
                activeTab === 'setup'
                  ? 'bg-amber-500 text-slate-950'
                  : 'bg-amber-50 text-amber-800 hover:bg-amber-100'
              }`}
            >
              <Settings className="w-4 h-4" />
              대회 설정 / 새 대진 생성
            </button>
          </div>
        </div>
      </nav>

      {/* 메인 콘텐츠 */}
      <main className="max-w-7xl mx-auto px-4 py-6">
        {/* 1. 종합 상황판 & 토너먼트 대진표 */}
        {activeTab === 'dashboard' && (
          <div className="space-y-6">
            {!data ? (
              <div className="bg-white rounded-2xl border border-slate-200 p-10 text-center space-y-4">
                <Trophy className="w-12 h-12 text-slate-300 mx-auto" />
                <h2 className="text-xl font-bold text-slate-800">
                  현재 [{currentSportObj.name}] 진행 중인 대회가 없습니다
                </h2>
                <p className="text-slate-500 text-sm">
                  오른쪽 상단 <strong>[대회 설정 / 새 대진 생성]</strong> 버튼을 눌러 참가 팀을 입력하고 토너먼트를 시작하세요.
                </p>
                <button
                  onClick={() => setActiveTab('setup')}
                  className="inline-flex items-center gap-2 bg-slate-900 text-white px-5 py-2.5 rounded-xl font-bold hover:bg-slate-800"
                >
                  <Settings className="w-4 h-4" />
                  새 대진표 만들기
                </button>
              </div>
            ) : (
              <>
                {/* 우승 배너 */}
                {champion && (
                  <div className="bg-gradient-to-r from-amber-400 via-yellow-300 to-amber-400 text-slate-950 rounded-2xl p-5 shadow-md flex flex-wrap items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <Award className="w-8 h-8 text-slate-900" />
                      <div>
                        <div className="text-xs font-extrabold uppercase tracking-wider">CHAMPION</div>
                        <div className="text-2xl font-black">{champion} 최종 우승!</div>
                      </div>
                    </div>
                    <button
                      onClick={handleExportCSV}
                      className="flex items-center gap-2 bg-slate-950 text-white px-4 py-2.5 rounded-xl text-sm font-bold hover:bg-slate-800 shadow"
                    >
                      <Download className="w-4 h-4" />
                      최종 결과 CSV(엑셀) 다운로드
                    </button>
                  </div>
                )}

                {/* 4개 코트 실시간 전광판 */}
                <section>
                  <div className="flex items-center justify-between mb-3">
                    <h2 className="text-lg font-extrabold flex items-center gap-2">
                      <Play className="w-5 h-5 text-emerald-600 fill-emerald-600" />
                      실시간 4코트 현황 ({data.config?.matchType === 'double' ? '복식' : '단식'} · {data.config?.targetScore}점제)
                    </h2>
                    <span className="text-xs text-slate-500">
                      대기 중인 경기: <strong>{pendingMatches.length}</strong>경기
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {[1, 2, 3, 4].map((courtNum) => {
                      const matchId = data.courts?.[courtNum];
                      const match = matchId ? data.matches?.[matchId] : null;

                      return (
                        <div
                          key={courtNum}
                          className={`rounded-2xl border-2 p-4 transition ${
                            match
                              ? 'bg-white border-emerald-500 shadow-sm'
                              : 'bg-slate-100/80 border-dashed border-slate-300'
                          }`}
                        >
                          <div className="flex items-center justify-between mb-3">
                            <span className="px-2.5 py-0.5 rounded-full text-xs font-black bg-slate-900 text-white">
                              COURT {courtNum}
                            </span>
                            {match ? (
                              <span className="text-xs font-bold text-emerald-600 flex items-center gap-1">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-ping" />
                                #{match.matchNumber} 경기중
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400 font-medium">대기 중</span>
                            )}
                          </div>

                          {match ? (
                            <div className="space-y-2.5">
                              <div className="flex items-center justify-between bg-slate-50 px-3 py-2 rounded-xl">
                                <span className="font-bold text-slate-800 truncate pr-2">{match.teamA}</span>
                                <span className="text-2xl font-black text-blue-600 font-mono">{match.scoreA}</span>
                              </div>
                              <div className="flex items-center justify-between bg-slate-50 px-3 py-2 rounded-xl">
                                <span className="font-bold text-slate-800 truncate pr-2">{match.teamB}</span>
                                <span className="text-2xl font-black text-rose-600 font-mono">{match.scoreB}</span>
                              </div>
                              <button
                                onClick={() => setActiveTab(`court${courtNum}`)}
                                className="w-full text-xs text-center text-slate-500 hover:text-slate-900 pt-1 underline"
                              >
                                {courtNum}코트 심판 화면 열기 →
                              </button>
                            </div>
                          ) : (
                            <div className="py-5 text-center space-y-2">
                              <p className="text-xs text-slate-400">진행 중인 경기가 없습니다</p>
                              {pendingMatches.length > 0 && (
                                <select
                                  onChange={(e) => {
                                    if (e.target.value) assignMatchToCourt(courtNum, e.target.value);
                                  }}
                                  defaultValue=""
                                  className="text-xs border border-slate-300 rounded-lg px-2 py-1.5 bg-white text-slate-700"
                                >
                                  <option value="" disabled>
                                    + 대기 경기 수동 배정
                                  </option>
                                  {pendingMatches.map((pm) => (
                                    <option key={pm.id} value={pm.id}>
                                      #{pm.matchNumber} {pm.teamA} vs {pm.teamB}
                                    </option>
                                  ))}
                                </select>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* 토너먼트 대진표 트리 */}
                <section className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm">
                  <div className="flex items-center justify-between mb-4">
                    <h2 className="text-lg font-extrabold flex items-center gap-2">
                      <Trophy className="w-5 h-5 text-amber-500" />
                      토너먼트 대진표 (승자 자동 진출)
                    </h2>
                    <span className="text-xs text-slate-400">좌우로 스크롤하여 전체 라운드를 확인하세요</span>
                  </div>

                  <div className="flex gap-6 overflow-x-auto pb-4">
                    {roundsList.map(({ round, matches }) => {
                      const isFinal = round === data.config?.totalRounds;
                      const roundLabel = isFinal
                        ? '결승전'
                        : round === data.config?.totalRounds - 1
                        ? '준결승 (4강)'
                        : `${round}라운드 (${matches.length * 2}강)`;

                      return (
                        <div key={round} className="min-w-[240px] flex-shrink-0 space-y-3">
                          <div className="text-center py-1.5 px-3 bg-slate-100 rounded-lg text-xs font-extrabold text-slate-700">
                            {roundLabel}
                          </div>

                          <div className="space-y-3">
                            {matches.map((m) => (
                              <div
                                key={m.id}
                                className={`rounded-xl border p-3 text-sm transition ${
                                  m.status === 'playing'
                                    ? 'border-emerald-500 bg-emerald-50/40 ring-2 ring-emerald-200'
                                    : m.status === 'finished'
                                    ? 'border-slate-200 bg-slate-50'
                                    : 'border-slate-200 bg-white'
                                }`}
                              >
                                <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1.5">
                                  <span>경기 #{m.matchNumber}</span>
                                  {m.status === 'playing' && (
                                    <span className="font-bold text-emerald-600">{m.court}코트 진행중</span>
                                  )}
                                  {m.status === 'finished' && (
                                    <span className="font-semibold text-slate-500">종료</span>
                                  )}
                                </div>

                                <div
                                  className={`flex justify-between items-center py-1 px-2 rounded ${
                                    m.winner === m.teamA ? 'bg-amber-100 font-black text-slate-900' : 'text-slate-700'
                                  }`}
                                >
                                  <span className="truncate">{m.teamA}</span>
                                  <span className="font-mono font-bold ml-2">
                                    {m.teamB === 'BYE' ? '-' : m.scoreA}
                                  </span>
                                </div>

                                <div className="border-t border-slate-100 my-1" />

                                <div
                                  className={`flex justify-between items-center py-1 px-2 rounded ${
                                    m.winner === m.teamB ? 'bg-amber-100 font-black text-slate-900' : 'text-slate-700'
                                  }`}
                                >
                                  <span className="truncate">{m.teamB}</span>
                                  <span className="font-mono font-bold ml-2">
                                    {m.teamB === 'BYE' ? '부전승' : m.scoreB}
                                  </span>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>
              </>
            )}
          </div>
        )}

        {/* 2. 코트별 심판 점수 입력 화면 */}
        {activeTab.startsWith('court') && (() => {
          const courtNum = Number(activeTab.replace('court', ''));
          const matchId = data?.courts?.[courtNum];
          const match = matchId ? data?.matches?.[matchId] : null;
          const goal = data?.config?.targetScore || 15;

          // 이 코트에서 가장 최근에 종료된 경기 찾기 (부전승 제외)
          const lastFinishedOnCourt = data?.matches
            ? Object.values(data.matches)
                .filter(
                  (item) =>
                    item.status === 'finished' &&
                    item.teamB !== 'BYE' &&
                    item.lastCourt === courtNum
                )
                .sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0))[0]
            : null;

          return (
            <div className="max-w-xl mx-auto space-y-4">
              <div className="bg-blue-600 text-white rounded-2xl p-4 flex items-center justify-between shadow">
                <div>
                  <span className="text-xs font-bold uppercase opacity-80">REFEREE MODE</span>
                  <h2 className="text-2xl font-black">{courtNum}번 코트 심판석</h2>
                </div>
                <div className="text-right text-xs">
                  <div>목표 점수: <strong>{goal}점</strong></div>
                  <div>{data?.config?.deuceRule ? '듀스 적용' : '듀스 없음'}</div>
                </div>
              </div>

              {!match ? (
                <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center space-y-3">
                  <p className="text-slate-600 font-bold">현재 {courtNum}번 코트에 배정된 경기가 없습니다.</p>
                  <p className="text-xs text-slate-400">
                    이전 경기가 끝나면 대기 중인 다음 경기가 자동으로 배정됩니다.
                  </p>
                </div>
              ) : (
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-6">
                  <div className="text-center">
                    <span className="inline-block px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-extrabold">
                      경기 #{match.matchNumber} ({match.round}라운드)
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="bg-blue-50/70 border-2 border-blue-200 rounded-2xl p-4 text-center space-y-4">
                      <div className="font-extrabold text-lg text-slate-900 truncate">{match.teamA}</div>
                      <div className="text-6xl font-black text-blue-600 font-mono py-2">{match.scoreA}</div>
                      <div className="space-y-2">
                        <button
                          onClick={() => updateScore(match.id, 'A', 1)}
                          className="w-full py-5 bg-blue-600 hover:bg-blue-700 active:scale-95 text-white rounded-xl font-black text-2xl shadow flex items-center justify-center gap-1 transition"
                        >
                          <Plus className="w-7 h-7" /> 1점
                        </button>
                        <button
                          onClick={() => updateScore(match.id, 'A', -1)}
                          className="w-full py-2 bg-white border border-slate-300 text-slate-600 rounded-lg text-xs font-bold flex items-center justify-center gap-1 hover:bg-slate-100"
                        >
                          <Minus className="w-3.5 h-3.5" /> 점수 취소 (-1)
                        </button>
                      </div>
                    </div>

                    <div className="bg-rose-50/70 border-2 border-rose-200 rounded-2xl p-4 text-center space-y-4">
                      <div className="font-extrabold text-lg text-slate-900 truncate">{match.teamB}</div>
                      <div className="text-6xl font-black text-rose-600 font-mono py-2">{match.scoreB}</div>
                      <div className="space-y-2">
                        <button
                          onClick={() => updateScore(match.id, 'B', 1)}
                          className="w-full py-5 bg-rose-600 hover:bg-rose-700 active:scale-95 text-white rounded-xl font-black text-2xl shadow flex items-center justify-center gap-1 transition"
                        >
                          <Plus className="w-7 h-7" /> 1점
                        </button>
                        <button
                          onClick={() => updateScore(match.id, 'B', -1)}
                          className="w-full py-2 bg-white border border-slate-300 text-slate-600 rounded-lg text-xs font-bold flex items-center justify-center gap-1 hover:bg-slate-100"
                        >
                          <Minus className="w-3.5 h-3.5" /> 점수 취소 (-1)
                        </button>
                      </div>
                    </div>
                  </div>

                  <button
                    onClick={() => finishMatch(courtNum, match.id)}
                    className="w-full py-4 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-black text-base shadow-md flex items-center justify-center gap-2 transition"
                  >
                    <CheckCircle2 className="w-5 h-5" />
                    경기 종료 및 승자 대진표 자동 반영
                  </button>
                </div>
              )}

              {/* 직전 종료 경기 되돌리기 영역 */}
              {lastFinishedOnCourt && (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-amber-900">
                    <div className="font-bold">
                      직전 종료: 경기 #{lastFinishedOnCourt.matchNumber} ({lastFinishedOnCourt.teamA}{' '}
                      <strong>{lastFinishedOnCourt.scoreA}</strong> :{' '}
                      <strong>{lastFinishedOnCourt.scoreB}</strong> {lastFinishedOnCourt.teamB})
                    </div>
                    <div className="text-amber-700 mt-0.5">
                      실수로 종료했다면 누적 점수를 유지한 채 다시 불러올 수 있습니다.
                    </div>
                  </div>
                  <button
                    onClick={() => undoFinishMatch(courtNum, lastFinishedOnCourt.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-amber-300 text-amber-900 text-xs font-extrabold hover:bg-amber-100 shadow-sm transition"
                  >
                    <Undo2 className="w-4 h-4" />
                    경기 종료 취소 (점수 유지)
                  </button>
                </div>
              )}
            </div>
          );
        })()}

        {/* 3. 대회 설정 및 대진표 생성 화면 */}
        {activeTab === 'setup' && (
          <div className="max-w-2xl mx-auto bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-6">
            <div>
              <h2 className="text-xl font-black text-slate-900">
                [{currentSportObj.name}] 새 토너먼트 대진 생성
              </h2>
              <p className="text-xs text-slate-500 mt-1">
                최대 32팀까지 지원하며, 2의 거듭제곱이 아닌 인원(예: 6팀, 12팀, 20팀)도 부전승이 자동 배치됩니다.
              </p>
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3.5 flex gap-2.5 text-xs text-amber-900">
              <ShieldAlert className="w-5 h-5 text-amber-600 flex-shrink-0" />
              <div>
                <strong>수업 보안 팁:</strong> 학생 개인정보 보호를 위해 실명이나 학번 대신{' '}
                <strong>팀명 또는 번호(예: 1조, A팀, 셔틀콕즈)</strong> 형태로 입력하는 것을 권장합니다.
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">경기 형태</label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setMatchType('single')}
                    className={`py-2.5 rounded-xl text-sm font-bold border ${
                      matchType === 'single'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    단식 (1:1)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMatchType('double')}
                    className={`py-2.5 rounded-xl text-sm font-bold border ${
                      matchType === 'double'
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    복식 (2:2)
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">목표 점수 선택</label>
                <div className="flex gap-2">
                  {[11, 15, 21].map((pt) => (
                    <button
                      key={pt}
                      type="button"
                      onClick={() => setTargetScore(pt)}
                      className={`flex-1 py-2.5 rounded-xl text-sm font-bold border ${
                        Number(targetScore) === pt
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white text-slate-700 border-slate-300'
                      }`}
                    >
                      {pt}점
                    </button>
                  ))}
                  <input
                    type="number"
                    min="1"
                    max="99"
                    value={targetScore}
                    onChange={(e) => setTargetScore(e.target.value)}
                    className="w-16 text-center border border-slate-300 rounded-xl text-sm font-bold"
                  />
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <div>
                <div className="text-sm font-bold text-slate-800">듀스(2점 차 승리) 규칙 적용</div>
                <div className="text-xs text-slate-500">해제 시 목표 점수 선취 팀이 즉시 승리합니다.</div>
              </div>
              <input
                type="checkbox"
                checked={deuceRule}
                onChange={(e) => setDeuceRule(e.target.checked)}
                className="w-5 h-5 accent-emerald-600"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-bold text-slate-700 flex items-center gap-1">
                  <Users className="w-4 h-4" />
                  참가 팀 목록 (한 줄에 한 팀씩, 최대 32팀)
                </label>
                <button
                  type="button"
                  onClick={handleShuffleTeams}
                  className="text-xs font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1"
                >
                  <Shuffle className="w-3.5 h-3.5" /> 순서 무작위 섞기
                </button>
              </div>
              <textarea
                rows={10}
                value={teamInput}
                onChange={(e) => setTeamInput(e.target.value)}
                placeholder="1팀&#10;2팀&#10;3팀&#10;4팀"
                className="w-full border border-slate-300 rounded-xl p-3 text-sm font-medium focus:outline-none focus:border-slate-900"
              />
              <div className="text-right text-xs text-slate-500 mt-1">
                현재 입력된 팀 수:{' '}
                <strong>
                  {teamInput.split('\n').filter((t) => t.trim().length > 0).length}
                </strong>{' '}
                / 32팀
              </div>
            </div>

            <button
              type="button"
              onClick={handleCreateTournament}
              className="w-full py-4 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-black text-base shadow-md flex items-center justify-center gap-2 transition"
            >
              <RotateCcw className="w-5 h-5" />
              토너먼트 대진표 생성 및 1~4코트 자동 배정
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
