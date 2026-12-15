import React, { useMemo, useState, useRef, useEffect } from 'react';
import { X, Search, ChefHat, Plus, Star, Box, PenLine } from 'lucide-react';
import { searchFoods, nutritionForAmount } from '../data/foodDatabase';
import { scaleNutrition, EMPTY_NUTRITION } from '../data/nutrition';
import { makeEntry } from '../utils/foodLog';
import { sortFoodsByUsage } from '../utils/foodUsage';
import { itemStock, formatStock } from '../utils/stockConverter';
import useBackClose from '../hooks/useBackClose';


/**
 * Cari & pilih makanan (Database/Resep/Manual). Tiap item yang dipilih langsung
 * dikirim lewat onAdd — porsi/satuan/sesi diatur belakangan di satu tempat: sheet
 * batch "Catat Makanan" (LogTab) atau editor gram inline (HistoryTab). Modal ini
 * gak nyimpen state porsi sendiri lagi, biar gak ada 2 cara beda buat hal yang sama.
 */
const FoodPickerModal = ({ t, theme, open, onClose, onAdd, onSearchAi, aiBusy = false, customFoods = [], recipes = [], domusItems = [], initialTab = 'db', favoriteFoods = [], initialTerm = '' }) => {
  const [tab, setTab] = useState(initialTab); // 'db' | 'recipes' | 'domus'
  const [term, setTerm] = useState(initialTerm);
  const [recipeTerm, setRecipeTerm] = useState('');
  const [domusTerm, setDomusTerm] = useState('');
  const [category, setCategory] = useState(null);
  const searchInputRef = useRef(null);
  const tabSearchInputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setTerm(initialTerm || '');
      setRecipeTerm('');
      setDomusTerm('');
    }
  }, [open, initialTerm]);

  useEffect(() => {
    if (open && tab === 'db') {
      const timer = setTimeout(() => {
        searchInputRef.current?.focus();
        if (initialTerm && searchInputRef.current) {
          searchInputRef.current.select();
        }
      }, 120);
      return () => clearTimeout(timer);
    }
  }, [open, tab, initialTerm]);

  const results = useMemo(() => {
    let list = searchFoods(term, customFoods);
    if (category) list = list.filter(f => f.category === category);
    return sortFoodsByUsage(list, favoriteFoods).slice(0, 60);
  }, [term, category, customFoods, favoriteFoods]);

  const filteredRecipes = useMemo(() => {
    const q = recipeTerm.toLowerCase().trim();
    if (!q) return recipes;
    const tokens = q.split(/\s+/);
    const nameMatches = [];
    const ingredientMatches = [];
    for (const r of recipes) {
      const name = (r.name || '').toLowerCase();
      if (tokens.every(tok => name.includes(tok))) {
        nameMatches.push(r);
        continue;
      }
      const ingText = (r.ingredients || [])
        .map(i => i.rawName || i.name || '')
        .join(' ')
        .toLowerCase();
      const combined = `${name} ${ingText}`;
      if (tokens.every(tok => combined.includes(tok))) {
        ingredientMatches.push(r);
      }
    }
    return [...nameMatches, ...ingredientMatches];
  }, [recipes, recipeTerm]);

  const filteredDomusItems = useMemo(() => {
    const q = domusTerm.toLowerCase().trim();
    if (!q) return domusItems;
    const tokens = q.split(/\s+/);
    const prefixMatches = [];
    const otherMatches = [];
    for (const item of domusItems) {
      const name = (item.name || '').toLowerCase();
      if (!tokens.every(tok => name.includes(tok))) continue;
      if (name.startsWith(q)) {
        prefixMatches.push(item);
      } else {
        otherMatches.push(item);
      }
    }
    return [...prefixMatches, ...otherMatches];
  }, [domusItems, domusTerm]);

  useBackClose(open, onClose);

  if (!open) return null;

  const addFood = (food) => {
    const grams = food.portion?.grams || 100;
    onAdd(makeEntry({
      name: food.name, foodId: food.id, grams, unit: food.unit,
      portion: food.portion,
      nutrition: nutritionForAmount(food, grams), source: 'db',
      baseNutrition: food.nutrition,
      baseGrams: 100,
    }));
  };



  const logRecipe = (recipe, portions = 1) => {
    onAdd(makeEntry({
      name: `${recipe.name} (${portions} porsi)`,
      grams: Math.round((recipe.totalGrams || 0) / (recipe.portions || 1) * portions),
      unit: 'porsi',
      nutrition: scaleNutrition(recipe.perPortion, portions),
      recipeId: recipe.id, source: 'recipe',
      baseNutrition: recipe.perPortion,
      baseGrams: (recipe.totalGrams || 0) / (recipe.portions || 1) || 1,
    }));
  };

  const addDomusItem = (item) => {
    // Coba tebak nutrisi dari namanya kalau bisa, kalau nggak kosongin
    const matches = searchFoods(item.name, customFoods);
    const bestMatch = matches.length > 0 ? matches[0] : null;
    const baseNutr = bestMatch ? bestMatch.nutrition : { ...EMPTY_NUTRITION };
    const grams = bestMatch?.portion?.grams || 100;
    
    onAdd(makeEntry({
      name: item.name, 
      domusItemId: item.id,
      grams, 
      unit: bestMatch ? bestMatch.unit : 'g',
      nutrition: bestMatch ? nutritionForAmount(bestMatch, grams) : baseNutr, 
      source: 'domus',
      baseNutrition: baseNutr,
      baseGrams: 100,
    }));
  };

  const triggerOnlineSearch = (rawQuery) => {
    const q = (rawQuery ?? term).trim();
    if (!q || aiBusy) return;
    searchInputRef.current?.blur();
    onSearchAi?.(q);
  };

  const inputCls = `w-full px-3 py-2.5 rounded-xl border ${t.border} ${t.inputBg} ${t.textMain} body-md outline-none`;

  return (
    <div className="fixed inset-0 z-[70] flex flex-col justify-end sm:items-center sm:justify-center bg-black/50 backdrop-blur-sm no-swipe" onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()}
        className={`w-full sm:max-w-md h-[85vh] flex flex-col rounded-t-3xl sm:rounded-3xl border ${theme === 'dark' ? 'bg-[#0a1510]/90 border-white/10' : 'bg-white/90 border-black/10'} backdrop-blur-3xl shadow-[0_-10px_50px_rgba(0,0,0,0.3)] anim-rise`}>
        {/* Header + tabs */}
        <div className="p-4 pb-3 shrink-0">
          <div className="flex items-center justify-between mb-3">
            <h2 className={`h2 ${t.textMain}`}>Tambah Item</h2>
            <button onClick={onClose} className={`p-2 rounded-xl ${t.btnBg}`}><X size={16} className={t.textMuted} /></button>
          </div>

          <div className={`flex gap-1 rounded-2xl p-1 ${t.bgSunken}`}>
            {[['db', 'Database', Search], ['recipes', 'Resep', ChefHat], ['domus', 'Domus', Box]].map(([id, label, Icon]) => (
              <button key={id} onClick={() => setTab(id)}
                className={`flex-1 flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-1.5 py-2 sm:py-3 rounded-xl text-xs sm:text-sm font-bold transition-all ${tab === id ? `${t.bgAccent} text-white shadow-glow` : t.textMuted}`}>
                <Icon size={15} /> <span>{label}</span>
              </button>
            ))}
          </div>

          {(tab === 'recipes' || tab === 'domus') && (() => {
            const isRecipe = tab === 'recipes';
            const value = isRecipe ? recipeTerm : domusTerm;
            const setValue = isRecipe ? setRecipeTerm : setDomusTerm;
            const placeholder = isRecipe ? 'Cari resep atau bahan…' : 'Cari bahan di Domus…';
            return (
              <div className={`mt-3 flex items-center gap-2.5 px-3.5 py-2.5 rounded-2xl border ${t.border} ${t.inputBg} focus-within:border-green-500/60 focus-within:ring-2 focus-within:ring-green-500/30 transition-all`}>
                <Search size={18} className={`${t.textMuted} shrink-0`} />
                <input
                  ref={tabSearchInputRef}
                  type="text"
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder={placeholder}
                  aria-label={placeholder}
                  className={`flex-1 bg-transparent outline-none body-md ${t.textMain} min-w-0`}
                />
                {value.trim() !== '' && (
                  <button
                    type="button"
                    onClick={() => {
                      setValue('');
                      tabSearchInputRef.current?.focus();
                    }}
                    aria-label="Hapus pencarian"
                    className={`min-w-[42px] min-h-[42px] -my-1.5 -mr-1.5 inline-flex items-center justify-center rounded-xl ${t.btnBg} ${t.textMuted} shrink-0`}
                  >
                    <X size={16} />
                  </button>
                )}
              </div>
            );
          })()}
        </div>

        {/* Konten scroll */}
        <div className="flex-1 overflow-y-auto px-4 pb-4">
          {/* ---------- TAB DATABASE ---------- */}
          {tab === 'db' && (
            <div className="space-y-1.5">
              {results.map(f => (
                <button key={f.id} onClick={() => addFood(f)}
                  className={`w-full flex items-center justify-between p-3 rounded-2xl border text-left transition-transform active:scale-[0.98] ${t.border} ${t.bgCard}`}>
                  <div className="min-w-0">
                    <p className={`body-md ${t.textMain} truncate flex items-center gap-1.5`}>
                      {favoriteFoods.includes(f.id) && <Star size={12} className="shrink-0 fill-amber-400 text-amber-400" />}
                      {f.name}
                      {f.isCustom && <PenLine size={12} className="shrink-0 text-white/50" />}
                    </p>
                    <p className={`caption font-medium ${t.textMuted}`}>{f.portion.label} · {Math.round(f.nutrition.kcal * f.portion.grams / 100)} kkal</p>
                  </div>
                  <span className={`shrink-0 ml-2 p-2 rounded-full ${t.bgAccentSoft} ${t.textAccent}`}><Plus size={18} /></span>
                </button>
              ))}
              {/* Tombol cari online jika user mengetik sesuatu */}
              {term.trim() !== '' && results.length > 0 && (
                <div className="pt-2 pb-1">
                  <button
                    type="button"
                    disabled={aiBusy}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => triggerOnlineSearch(term)}
                    className={`w-full flex items-center justify-between p-3.5 rounded-2xl border border-emerald-500/30 hover:border-emerald-500/60 ${t.bgAccentSoft} transition-all active:scale-[0.98] disabled:opacity-60`}
                  >
                    <div className="text-left min-w-0">
                      <p className="body-md font-bold truncate">{aiBusy ? 'Mencari…' : `Cari "${term}" online`}</p>
                      <p className={`caption ${t.textMuted} truncate`}>Cari di database internet</p>
                    </div>
                    <span className={`shrink-0 px-3.5 py-1.5 rounded-xl body-md font-bold ${t.bgAccent} text-white shadow-sm`}>
                      {aiBusy ? 'Mencari…' : 'Cari'}
                    </span>
                  </button>
                </div>
              )}

              {results.length === 0 && (
                <div className="flex flex-col items-center justify-center py-10 gap-3">
                  <p className={`body-md text-center ${t.textMuted}`}>Tidak ditemukan di database lokal.</p>
                  {term.trim() !== '' && (
                    <button
                      type="button"
                      disabled={aiBusy}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => triggerOnlineSearch(term)}
                      className={`px-5 py-2.5 rounded-2xl ${t.bgAccent} text-white font-bold body-md active:scale-95 transition-transform disabled:opacity-60`}
                    >
                      {aiBusy ? 'Mencari…' : `Cari "${term}" online`}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          {/* ---------- TAB RESEP ---------- */}
          {tab === 'recipes' && (
            <div className="space-y-1.5">
              {recipes.length === 0 && <p className={`body-md text-center py-6 ${t.textMuted}`}>Belum ada resep. Buat dulu di Tab Resep 👨‍🍳</p>}
              {recipes.length > 0 && filteredRecipes.length === 0 && (
                <div className="flex flex-col items-center justify-center py-8 gap-3">
                  <p className={`body-md text-center ${t.textMuted}`}>Resep tidak ditemukan.</p>
                  <button
                    type="button"
                    onClick={() => setRecipeTerm('')}
                    className={`min-h-[42px] px-4 py-2 rounded-xl body-md font-bold ${t.btnBg} ${t.textMain}`}
                  >
                    Reset pencarian
                  </button>
                </div>
              )}
              {filteredRecipes.map(r => (
                <div key={r.id} className={`flex items-center justify-between p-3 rounded-2xl border ${t.border} ${t.bgCard}`}>
                  <div className="min-w-0">
                    <p className={`body-md ${t.textMain} truncate`}>{r.name}</p>
                    <p className={`caption font-medium ${t.textMuted}`}>{Math.round(r.perPortion?.kcal || 0)} kkal/porsi · {r.ingredients?.length || 0} bahan</p>
                  </div>
                  <button onClick={() => logRecipe(r, 1)} className={`shrink-0 ml-2 px-3.5 py-2.5 rounded-xl body-md font-bold ${t.bgAccent} shadow-glow`}>+1 porsi</button>
                </div>
              ))}
            </div>
          )}

          {/* ---------- TAB DOMUS ---------- */}
          {tab === 'domus' && (
            <div className="space-y-1.5">
              {domusItems.length === 0 && <p className={`body-md text-center py-6 ${t.textMuted}`}>Belum ada bahan makanan di Kulkas Domus.</p>}
              {domusItems.length > 0 && filteredDomusItems.length === 0 && (
                <div className="flex flex-col items-center justify-center py-8 gap-3">
                  <p className={`body-md text-center ${t.textMuted}`}>Bahan Domus tidak ditemukan.</p>
                  <button
                    type="button"
                    onClick={() => setDomusTerm('')}
                    className={`min-h-[42px] px-4 py-2 rounded-xl body-md font-bold ${t.btnBg} ${t.textMain}`}
                  >
                    Reset pencarian
                  </button>
                </div>
              )}
              {filteredDomusItems.map(item => (
                <button key={item.id} onClick={() => addDomusItem(item)}
                  className={`w-full flex items-center justify-between p-3 rounded-2xl border text-left transition-transform active:scale-[0.98] ${t.border} ${t.bgCard}`}>
                  <div className="min-w-0">
                    <p className={`body-md ${t.textMain} truncate flex items-center gap-1`}>
                      {item.name}
                    </p>
                    <p className={`caption font-medium ${t.textMuted}`}>Sisa: {formatStock(itemStock(item)) || '?'}</p>
                  </div>
                  <span className={`shrink-0 ml-2 p-2 rounded-full ${t.bgAccentSoft} ${t.textAccent}`}><Plus size={18} /></span>
                </button>
              ))}
            </div>
          )}

        </div>

        {/* Search bar — dibuat besar, mentereng, dan mudah dijangkau */}
        {tab === 'db' && (
          <div className="shrink-0 p-3.5 pt-2 pb-5 sm:pb-4 border-t border-white/10 bg-black/40 backdrop-blur-md">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                triggerOnlineSearch(term);
              }}
              className="flex items-center gap-3 px-4 py-3.5 rounded-2xl border-2 border-emerald-500/40 focus-within:border-emerald-400 bg-neutral-900/90 dark:bg-black/70 shadow-lg shadow-emerald-500/10 focus-within:shadow-[0_0_25px_rgba(16,185,129,0.25)] transition-all"
            >
              <Search size={20} className="text-emerald-400 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                enterKeyHint="search"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="Ketik nama makanan di sini…"
                className="flex-1 bg-transparent outline-none text-base font-semibold text-white placeholder:text-neutral-400 dark:placeholder:text-neutral-500 min-w-0"
              />
              {term.trim() !== '' && (
                <button
                  type="button"
                  onClick={() => {
                    setTerm('');
                    searchInputRef.current?.focus();
                  }}
                  className="p-2 rounded-full bg-white/10 hover:bg-white/20 text-neutral-400 hover:text-white transition-colors shrink-0"
                  title="Hapus"
                >
                  <X size={15} />
                </button>
              )}
              <button type="submit" className="sr-only" tabIndex={-1} aria-hidden="true">Cari</button>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};

export default FoodPickerModal;
