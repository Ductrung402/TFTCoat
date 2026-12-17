import React, { useMemo, useState } from 'react';
import { BookOpen, Search, Shield, Sparkles, Swords } from 'lucide-react';
import type { TierRank } from '@core/schemas';
import { AugmentBadge, ChampionCard, ItemBadge, TraitPill } from '@renderer/components/ui';
import { loc, t } from '@renderer/i18n/ui-i18n';
import { type LibrarySubTabId, useAppStore } from '@renderer/store/app-store';

const TIERS: TierRank[] = ['S', 'A', 'B', 'C'];

export const MetaLibraryPage: React.FC = () => {
  const catalogData = useAppStore((s) => s.catalogData);
  const lang = useAppStore((s) => s.config.language);
  const subTab = useAppStore((s) => s.librarySubTab);
  const setSubTab = useAppStore((s) => s.setLibrarySubTab);
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();

  const components = useMemo(
    () => (catalogData?.items ?? []).filter((i) => i.category === 'component'),
    [catalogData],
  );

  const recipeLookup = useMemo(() => {
    const map = new Map<string, { id: string; name: string; iconUrl: string | null }>();
    for (const item of catalogData?.items ?? []) {
      if (item.composition && item.composition.length === 2) {
        const key = [...item.composition].sort().join('+');
        map.set(key, {
          id: item.id,
          name: loc(item.name, lang),
          iconUrl: item.iconUrl,
        });
      }
    }
    return map;
  }, [catalogData, lang]);

  const tabs: Array<{ id: LibrarySubTabId; label: string }> = [
    { id: 'champions', label: `${t('Tướng', lang)} (${catalogData?.champions.length ?? 0})` },
    { id: 'items', label: `${t('Trang bị & Ma trận ghép', lang)} (${catalogData?.items.length ?? 0})` },
    { id: 'augments', label: `${t('Lõi nâng cấp', lang)} (${catalogData?.augments.length ?? 0})` },
    { id: 'traits', label: `${t('Tộc / Hệ & Ấn', lang)} (${catalogData?.traits.length ?? 0})` },
    { id: 'mechanics', label: t('Cơ chế mùa & Balance', lang) },
  ];

  const championsFiltered = (catalogData?.champions ?? []).filter(
    (c) => !q || c.name.vi.toLowerCase().includes(q) || c.name.en.toLowerCase().includes(q),
  );

  const itemsFiltered = (catalogData?.items ?? []).filter(
    (i) => !q || i.name.vi.toLowerCase().includes(q) || i.name.en.toLowerCase().includes(q),
  );

  const augmentsFiltered = (catalogData?.augments ?? []).filter(
    (a) => !q || a.name.vi.toLowerCase().includes(q) || a.name.en.toLowerCase().includes(q),
  );

  return (
    <div className="space-y-4">
      <div className="p-3.5 rounded-[16px] border border-[#202632] bg-[#0e121a] flex flex-wrap items-center justify-between gap-3">
        <div className="tier-group-tabs">
          {tabs.map((item) => (
            <button
              key={item.id}
              onClick={() => setSubTab(item.id)}
              className={subTab === item.id ? 'active' : ''}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[#738096] absolute left-3 top-2.5" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('Tìm bài meta hoặc tên tướng...', lang)}
            className="h-[38px] pl-9 pr-3 rounded-[10px] bg-[#171c25] border border-[#29313e] text-xs text-[#e8edf5] w-60 outline-none focus:border-[#f1be2f]"
          />
        </div>
      </div>

      {/* Champions Tier List */}
      {subTab === 'champions' && (
        <div className="space-y-3">
          {TIERS.map((tier) => {
            const list = championsFiltered.filter((c) => c.tier === tier);
            if (list.length === 0) return null;
            return (
              <div key={tier} className={`desktop-tier-row tier-row-${tier.toLowerCase()}`}>
                <div className="desktop-tier-label">{tier}</div>
                <div className="p-3.5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {list.map((c) => (
                    <div
                      key={c.id}
                      className="p-2.5 rounded-[11px] border border-[#252d39] bg-[#121821] flex items-start gap-2.5 text-xs"
                    >
                      <ChampionCard
                        name={loc(c.name, lang)}
                        cost={c.cost}
                        iconUrl={c.iconUrl}
                        size="tier"
                        isLocked={Boolean(c.unlockRule)}
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="font-extrabold text-sm text-[#f7f9fc] truncate">
                            {loc(c.name, lang)}
                          </span>
                          <span className="text-[11px] font-bold text-[#f1be2f]">{c.cost}g</span>
                        </div>
                        <div className="text-[11px] text-[#9da8b9] truncate">
                          {c.role} ({c.damageType}) · {c.traits.join(', ')}
                        </div>
                        <div className="text-[10.5px] text-[#738096]">
                          HP {c.stats.hp} · AD {c.stats.ad} · Mana {c.stats.initialMana}/{c.stats.mana}
                        </div>
                        {c.unlockRule && (
                          <div className="px-2 py-1 rounded bg-[#2a1c38] border border-[#a855f7]/50 text-[#e9d5ff] text-[10.5px]">
                            🔓 {loc(c.unlockRule.description, lang)}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Items Recipe Matrix + Tier List */}
      {subTab === 'items' && (
        <div className="space-y-4">
          {components.length > 0 && (
            <div className="p-4 rounded-[16px] border border-[#202632] bg-[#0e121a] overflow-x-auto">
              <h3 className="text-sm font-extrabold text-[#f1be2f] mb-3 flex items-center gap-1.5">
                <Swords className="w-4 h-4" /> {t('Ma trận công thức ghép trang bị (2 mảnh)', lang)}
              </h3>
              <table className="w-full text-[11px] border-collapse">
                <thead>
                  <tr>
                    <th className="p-2 border border-[#202632] bg-[#090c12] text-[#738096]">Mảnh</th>
                    {components.map((c) => (
                      <th key={c.id} className="p-2 border border-[#202632] bg-[#090c12] text-[#e6edf5]">
                        <div className="flex flex-col items-center gap-1">
                          <ItemBadge name={loc(c.name, lang)} iconUrl={c.iconUrl} size="small" />
                          <span className="truncate max-w-[74px] text-[10px]">{loc(c.name, lang)}</span>
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {components.map((rowItem) => (
                    <tr key={rowItem.id}>
                      <td className="p-2 border border-[#202632] bg-[#090c12] font-bold text-[#e6edf5]">
                        <div className="flex items-center gap-1.5">
                          <ItemBadge name={loc(rowItem.name, lang)} iconUrl={rowItem.iconUrl} size="small" />
                          <span className="whitespace-nowrap">{loc(rowItem.name, lang)}</span>
                        </div>
                      </td>
                      {components.map((colItem) => {
                        const key = [rowItem.id, colItem.id].sort().join('+');
                        const crafted = recipeLookup.get(key);
                        return (
                          <td
                            key={colItem.id}
                            className={`p-1.5 border border-[#202632] text-center ${
                              crafted ? 'bg-[#121821] text-[#e6edf5]' : 'text-[#475569]'
                            }`}
                          >
                            {crafted ? (
                              <div className="flex flex-col items-center gap-0.5" title={crafted.name}>
                                <ItemBadge name={crafted.name} iconUrl={crafted.iconUrl} size="small" />
                                <span className="text-[9.5px] truncate max-w-[72px]">{crafted.name}</span>
                              </div>
                            ) : (
                              '—'
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="space-y-2.5">
            {TIERS.map((tier) => {
              const list = itemsFiltered.filter((i) => i.tier === tier);
              if (list.length === 0) return null;
              return (
                <div key={tier} className={`desktop-tier-row tier-row-${tier.toLowerCase()}`}>
                  <div className="desktop-tier-label">{tier}</div>
                  <div className="p-3.5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {list.map((it) => (
                      <div
                        key={it.id}
                        className="p-2.5 rounded-[10px] border border-[#252d39] bg-[#121821] flex items-center gap-2.5 text-xs"
                      >
                        <ItemBadge name={loc(it.name, lang)} iconUrl={it.iconUrl} size="tier" tier={it.tier} />
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-[#f7f9fc] truncate">{loc(it.name, lang)}</div>
                          <div className="text-[11px] text-[#9da8b9] truncate">
                            {it.category}
                            {it.traitGranted ? ` · Ấn ${it.traitGranted}` : ''}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Augments Tier List */}
      {subTab === 'augments' && (
        <div className="space-y-3">
          {TIERS.map((tier) => {
            const list = augmentsFiltered.filter((a) => a.globalTier === tier);
            if (list.length === 0) return null;
            return (
              <div key={tier} className={`desktop-tier-row tier-row-${tier.toLowerCase()}`}>
                <div className="desktop-tier-label">{tier}</div>
                <div className="p-3.5 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {list.map((a) => (
                    <AugmentBadge
                      key={a.id}
                      name={loc(a.name, lang)}
                      rarity={a.rarity}
                      tier={a.globalTier}
                      stats={a.stats}
                    />
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Traits & Emblems */}
      {subTab === 'traits' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {(catalogData?.traits ?? [])
            .filter((tItem) => !q || tItem.name.vi.toLowerCase().includes(q) || tItem.name.en.toLowerCase().includes(q))
            .map((tr) => (
              <div
                key={tr.id}
                className="p-4 rounded-[14px] border border-[#202632] bg-[#0e121a] space-y-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-[#f1be2f]" />
                    <span className="font-extrabold text-sm text-[#f7f9fc]">{loc(tr.name, lang)}</span>
                  </div>
                  <span className="text-[11px] text-[#9da8b9]">
                    {tr.type}
                    {tr.emblemItemId ? ` · Ấn: ${tr.emblemItemId}` : ''}
                  </span>
                </div>
                <p className="text-[#cbd5e1] leading-relaxed">{loc(tr.description, lang)}</p>
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {tr.breakpoints.map((bp, idx) => (
                    <TraitPill
                      key={idx}
                      name={`(${bp.min}) ${bp.effectSummary}`}
                      count={bp.min}
                      breakpoints={[bp.min]}
                      activeMin={bp.min}
                      styleTier={bp.style === 'chromatic' ? 'prismatic' : bp.style === 'unique' ? 'gold' : bp.style}
                      variant="card"
                    />
                  ))}
                </div>
              </div>
            ))}
        </div>
      )}

      {/* Set Mechanics & Balance */}
      {subTab === 'mechanics' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
          <div className="p-4 rounded-[14px] border border-[#202632] bg-[#0e121a] space-y-3">
            <h3 className="text-sm font-extrabold text-[#f1be2f] flex items-center gap-1.5">
              <Sparkles className="w-4 h-4" />
              {catalogData?.setMechanics.rewardTrackName ?? 'Set Mechanics Reward Track'} (
              {catalogData?.setMechanics.setCode})
            </h3>
            <p className="text-[#9da8b9]">
              Mốc Hyperpop: {catalogData?.setMechanics.hyperpopThresholds.join(' / ')} năng lượng
            </p>
            <div className="space-y-2">
              {(catalogData?.setMechanics.rewardTiers ?? []).map((tier) => (
                <div
                  key={tier.level}
                  className="p-3 rounded-[10px] border border-[#252d39] bg-[#121821]"
                >
                  <div className="font-bold text-[#ffd54f]">
                    Cấp {tier.level} (Ngưỡng {tier.threshold}) — {tier.valueLabel}
                  </div>
                  <div className="text-[#cbd5e1] mt-1 space-y-0.5">
                    {tier.options.map((opt, idx) => (
                      <div key={idx}>
                        [{opt.odds}] {opt.rewards.map((r) => `${r.count}× ${r.name}`).join(', ')}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="p-4 rounded-[14px] border border-[#202632] bg-[#0e121a] space-y-3">
            <h3 className="text-sm font-extrabold text-[#3fb950] flex items-center gap-1.5">
              <BookOpen className="w-4 h-4" />
              Balance Notes & Patch History
            </h3>
            <div className="space-y-2.5">
              {(catalogData?.setMechanics.balanceNotes ?? []).map((note, idx) => (
                <div
                  key={idx}
                  className="p-3 rounded-[10px] border border-[#252d39] bg-[#121821] space-y-1.5"
                >
                  <div className="font-extrabold text-[#f7f9fc]">
                    Patch {note.patch} · {note.date}
                  </div>
                  <p className="text-[#9da8b9]">{note.summary}</p>
                  <div className="space-y-1 pt-1">
                    {note.changes.map((ch, cIdx) => (
                      <div key={cIdx} className="flex items-start gap-2">
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${
                            ch.kind === 'buff'
                              ? 'bg-[#0f3324] text-[#7ff0b5]'
                              : ch.kind === 'nerf'
                                ? 'bg-[#36131c] text-[#ff8a98]'
                                : 'bg-[#2a2313] text-[#ffd54f]'
                          }`}
                        >
                          {ch.kind}
                        </span>
                        <span className="text-[#e6edf5]">
                          <strong>{ch.target}:</strong> {ch.detail}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
