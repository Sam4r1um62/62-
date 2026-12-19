import { useMemo } from 'react';
import { Trash2 } from 'lucide-react';
import { TEAM_META, formatCost } from '../game/factions';
import type { MatchRecord } from '../game/types';

interface BattleLogViewProps {
  history: MatchRecord[];
  onClearHistory: () => void;
}

const ARENA_NAMES: Record<string, string> = {
  open: '开阔深空',
  asteroid: '小行星带',
  binary: '双星热区',
};

const MODE_NAMES: Record<string, string> = {
  ai: 'AI自动',
  command: '指令',
  manual: '手动',
};

export function BattleLogView({ history, onClearHistory }: BattleLogViewProps) {
  const leaderboard = useMemo(() => {
    const map = new Map<
      string,
      { name: string; matches: number; wins: number; totalDmg: number; totalLoss: number }
    >();
    for (const rec of history) {
      for (const s of rec.ships) {
        const cur = map.get(s.name) ?? {
          name: s.name,
          matches: 0,
          wins: 0,
          totalDmg: 0,
          totalLoss: 0,
        };
        cur.matches += 1;
        if (rec.winner === s.team) cur.wins += 1;
        cur.totalDmg += s.damageDealt;
        cur.totalLoss += s.lossCost ?? 0;
        map.set(s.name, cur);
      }
    }
    return Array.from(map.values()).sort((a, b) => {
      const wrA = a.matches ? a.wins / a.matches : 0;
      const wrB = b.matches ? b.wins / b.matches : 0;
      if (wrB !== wrA) return wrB - wrA;
      return b.totalDmg - a.totalDmg;
    });
  }, [history]);

  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-[#07090e] p-6">
      <div className="max-w-[1160px] mx-auto space-y-8">
        <div className="flex items-center justify-between border-b border-[#1e293b] pb-4">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-100">
              战绩档案与战损统计
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              本地记录所有模拟交战结果（含多方混战），统计胜率、场均伤害与平均战损造价。
            </p>
          </div>
          {history.length > 0 && (
            <button
              onClick={onClearHistory}
              className="px-3 py-1.5 text-xs text-rose-300 border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 rounded flex items-center gap-1.5 whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              清空记录
            </button>
          )}
        </div>

        {history.length === 0 ? (
          <div className="py-20 text-center border border-[#1e293b] bg-[#0b0f17]">
            <p className="text-sm text-slate-400">暂无交战记录</p>
            <p className="mt-1 text-xs text-slate-500">
              前往“电子斗蛐蛐”完成一场模拟战斗，数据将自动汇总在此。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-[430px_1fr] gap-6 items-start">
            {/* Win Rate Leaderboard */}
            <section className="border border-[#1e293b] bg-[#0b0f17] p-4">
              <h3 className="text-sm font-semibold text-slate-200 mb-3">舰船胜率排行</h3>
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-slate-500 border-b border-[#1e293b]">
                    <th className="py-2 text-left font-medium">舰名</th>
                    <th className="py-2 px-1.5 text-right font-medium">场</th>
                    <th className="py-2 px-1.5 text-right font-medium">胜率</th>
                    <th className="py-2 px-1.5 text-right font-medium">场均伤</th>
                    <th className="py-2 pl-1.5 text-right font-medium">场均损</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#1e293b]">
                  {leaderboard.map((row) => {
                    const wr = Math.round((row.wins / row.matches) * 100);
                    return (
                      <tr key={row.name}>
                        <td className="py-2 font-medium text-slate-200 truncate max-w-[150px]">{row.name}</td>
                        <td className="py-2 px-1.5 text-right font-mono-num text-slate-400">{row.matches}</td>
                        <td className="py-2 px-1.5 text-right font-mono-num text-sky-300">{wr}%</td>
                        <td className="py-2 px-1.5 text-right font-mono-num text-slate-300">
                          {Math.round(row.totalDmg / row.matches)}
                        </td>
                        <td className="py-2 pl-1.5 text-right font-mono-num text-rose-300/90">
                          {Math.round(row.totalLoss / row.matches)}Cr
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>

            {/* Match History Log */}
            <section className="border border-[#1e293b] bg-[#0b0f17] p-4">
              <h3 className="text-sm font-semibold text-slate-200 mb-3">
                近期交战记录 ({history.length})
              </h3>
              <div className="divide-y divide-[#1e293b]">
                {history.map((rec) => {
                  const hasSummaries = Array.isArray(rec.teamSummaries) && rec.teamSummaries.length > 0;
                  const winMeta =
                    rec.winner && rec.winner !== 'draw' ? TEAM_META[rec.winner] : null;
                  return (
                    <div key={rec.id} className="py-3 flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        {hasSummaries ? (
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                            {rec.teamSummaries.map((ts, idx) => {
                              const tm = TEAM_META[ts.team];
                              return (
                                <span key={ts.team} className="inline-flex items-center gap-1">
                                  {idx > 0 && <span className="text-slate-600 mr-1">vs</span>}
                                  <span className={`${tm.textClass} font-medium`}>
                                    {ts.names.join(' + ')}
                                  </span>
                                  <span className="text-[10px] font-mono-num text-rose-300/80">
                                    (-{formatCost(ts.lossCost)})
                                  </span>
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 text-sm">
                            <span className="text-sky-300 font-medium truncate">
                              {rec.alphaNames.join(' + ')}
                            </span>
                            <span className="text-slate-600 text-xs">vs</span>
                            <span className="text-amber-300 font-medium truncate">
                              {rec.bravoNames.join(' + ')}
                            </span>
                          </div>
                        )}
                        <div className="text-[11px] text-slate-500 font-mono-num">
                          {ARENA_NAMES[rec.arena] ?? rec.arena} · {MODE_NAMES[rec.controlMode] ?? rec.controlMode} ·{' '}
                          {rec.teamCount ?? 2}方 · 耗时 {rec.durationSec.toFixed(1)}s
                        </div>
                      </div>
                      <div
                        className={`text-xs font-semibold whitespace-nowrap ${
                          winMeta ? winMeta.textClass : 'text-slate-400'
                        }`}
                      >
                        {winMeta ? `${winMeta.label}胜` : '平局'}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
