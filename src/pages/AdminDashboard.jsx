import { useState, useEffect, useCallback } from 'react';
import { Check, X, Edit, AlertTriangle, ArrowLeft } from 'lucide-react';
import { db } from '../firebase';
import { collection, getDocs, getDoc, deleteDoc, doc, setDoc, query, limit } from 'firebase/firestore';

export default function AdminDashboard({ user, t, embedded, isAdmin: isAdminProp, showConfirm, showAlert, showToast }) {
  const [isAdmin, setIsAdmin] = useState(typeof isAdminProp === 'boolean' ? isAdminProp : false);
  const [pendingFoods, setPendingFoods] = useState([]);
  const [signals, setSignals] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editingId, setEditingId] = useState(null);
  const [editName, setEditName] = useState('');
  const [editKcal, setEditKcal] = useState('');

  useEffect(() => {
    if (typeof isAdminProp === 'boolean') {
      setIsAdmin(isAdminProp);
      return;
    }
    let cancelled = false;
    if (!user?.uid) {
      setIsAdmin(false);
      return;
    }
    getDoc(doc(db, 'logym_admins', user.uid))
      .then((snap) => { if (!cancelled) setIsAdmin(snap.exists()); })
      .catch(() => { if (!cancelled) setIsAdmin(false); });
    return () => { cancelled = true; };
  }, [isAdminProp, user?.uid]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const pSnap = await getDocs(query(collection(db, 'lomeal_pending_foods'), limit(100)));
      setPendingFoods(pSnap.docs.map(d => ({ id: d.id, ...d.data() })));

      const sSnap = await getDocs(query(collection(db, 'lomeal_correction_signals'), limit(100)));
      setSignals(sSnap.docs.map(d => ({ id: d.id, ...d.data() })));
    } catch (e) {
      console.error(e);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isAdmin) {
      loadData();
    }
  }, [isAdmin, loadData]);

  const notifyError = async (msg) => {
    if (showAlert) await showAlert(msg);
    else showToast?.(msg);
  };

  const handleApprove = async (food) => {
    try {
      const { id, ...data } = food;
      await setDoc(doc(db, 'lomeal_verified_foods', id), data);
      await deleteDoc(doc(db, 'lomeal_pending_foods', id));
      setPendingFoods(prev => prev.filter(f => f.id !== id));
      showToast?.('Makanan disetujui');
    } catch (e) {
      console.error(e);
      await notifyError('Gagal menyetujui makanan');
    }
  };

  const handleReject = async (id) => {
    const confirmed = showConfirm
      ? await showConfirm('Tolak dan hapus makanan ini dari daftar tunggu?', { title: 'Tolak Makanan', confirmText: 'Tolak', danger: true })
      : true;
    if (!confirmed) return;
    try {
      await deleteDoc(doc(db, 'lomeal_pending_foods', id));
      setPendingFoods(prev => prev.filter(f => f.id !== id));
      showToast?.('Makanan ditolak');
    } catch (e) {
      console.error(e);
      await notifyError('Gagal menolak makanan');
    }
  };

  const startEdit = (food) => {
    setEditingId(food.id);
    setEditName(food.name || '');
    setEditKcal(String(food.nutrition?.kcal ?? 0));
  };

  const saveEdit = async (food) => {
    const cleanName = editName.trim();
    const kcalNum = Number(editKcal);
    if (!cleanName || Number.isNaN(kcalNum) || kcalNum < 0) {
      await notifyError('Nama dan kalori harus valid');
      return;
    }
    const updatedFood = {
      ...food,
      name: cleanName,
      nutrition: { ...food.nutrition, kcal: kcalNum },
    };
    try {
      await setDoc(doc(db, 'lomeal_pending_foods', food.id), updatedFood);
      setPendingFoods(prev => prev.map(f => f.id === food.id ? updatedFood : f));
      setEditingId(null);
      showToast?.('Perubahan disimpan');
    } catch (e) {
      console.error(e);
      await notifyError('Gagal menyimpan perubahan');
    }
  };

  const handleDeleteSignal = async (id) => {
    try {
      await deleteDoc(doc(db, 'lomeal_correction_signals', id));
      setSignals(prev => prev.filter(s => s.id !== id));
      showToast?.('Sinyal koreksi dihapus');
    } catch (e) {
      console.error(e);
      await notifyError('Gagal menghapus sinyal');
    }
  };

  if (!isAdmin) return null;

  return (
    <div className={embedded ? 'space-y-4' : `min-h-screen ${t.bgApp} ${t.textMain} pb-24`}>
      {!embedded && (
        <div className={`${t.bgCard} p-4 flex items-center sticky top-0 z-10 border-b ${t.border}`}>
          <button onClick={() => window.history.back()} className={`min-h-[42px] min-w-[42px] flex items-center justify-center rounded-full ${t.btnBg} mr-3`}>
            <ArrowLeft size={20} />
          </button>
          <h1 className="h3 font-bold">Panel Admin</h1>
        </div>
      )}

      <div className={embedded ? 'space-y-8' : 'p-4 space-y-8'}>
        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="h3 font-bold flex items-center gap-2">
              <Check className="text-green-500" size={20} /> Menunggu Tinjauan
            </h2>
            {pendingFoods.length > 0 && (
              <span className={`caption font-bold px-2.5 py-1 rounded-full ${t.bgAccentSoft} ${t.textAccent}`}>
                {pendingFoods.length}
              </span>
            )}
          </div>
          {loading && <p className={t.textMuted}>Memuat...</p>}
          {!loading && pendingFoods.length === 0 && <p className={t.textMuted}>Belum ada makanan menunggu tinjauan.</p>}

          <div className="space-y-4">
            {pendingFoods.map(food => (
              <div key={food.id} className={`${t.bgCardSoft} border ${t.border} p-4 rounded-2xl`}>
                {editingId === food.id ? (
                  <div className="space-y-3">
                    <div>
                      <label className={`caption font-bold ${t.textMuted} block mb-1`}>Nama Makanan</label>
                      <input
                        type="text"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                        className={`w-full px-3.5 py-2.5 rounded-xl border ${t.border} ${t.inputBg} ${t.textMain} text-base font-medium outline-none`}
                      />
                    </div>
                    <div>
                      <label className={`caption font-bold ${t.textMuted} block mb-1`}>Kalori</label>
                      <input
                        type="number"
                        min="0"
                        value={editKcal}
                        onChange={(e) => setEditKcal(e.target.value)}
                        className={`w-full px-3.5 py-2.5 rounded-xl border ${t.border} ${t.inputBg} ${t.textMain} text-base font-medium outline-none`}
                      />
                    </div>
                    <div className="flex gap-2">
                      <button
                        onClick={() => saveEdit(food)}
                        className={`flex-1 min-h-[42px] py-2 rounded-xl font-bold ${t.bgAccent} text-white`}
                      >
                        Simpan
                      </button>
                      <button
                        onClick={() => setEditingId(null)}
                        className={`flex-1 min-h-[42px] py-2 rounded-xl font-bold ${t.btnBg} ${t.textMain}`}
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between items-start mb-2">
                      <div>
                        <h3 className="font-bold text-lg">{food.name}</h3>
                        <p className={`caption ${t.textMuted}`}>{food.grams} {food.unit || 'g'} · {food.source}</p>
                        <p className={`text-base font-medium ${t.textAccent} mt-1`}>
                          {food.nutrition?.kcal} kkal (P:{food.nutrition?.protein} C:{food.nutrition?.carbs} L:{food.nutrition?.fat})
                        </p>
                        {food.searchCount > 0 && (
                          <p className={`caption ${t.textMuted} mt-1`}>Dicari {food.searchCount} kali</p>
                        )}
                      </div>
                    </div>
                    <div className="flex gap-2 mt-4">
                      <button onClick={() => handleApprove(food)} className="flex-1 min-h-[42px] flex items-center justify-center gap-2 py-2 bg-green-500/20 text-green-500 rounded-xl font-medium hover:bg-green-500/30">
                        <Check size={18} /> Setujui
                      </button>
                      <button onClick={() => startEdit(food)} className={`flex-1 min-h-[42px] flex items-center justify-center gap-2 py-2 ${t.btnBg} rounded-xl font-medium`}>
                        <Edit size={18} /> Ubah
                      </button>
                      <button onClick={() => handleReject(food.id)} className="flex-1 min-h-[42px] flex items-center justify-center gap-2 py-2 bg-red-500/20 text-red-400 rounded-xl font-medium hover:bg-red-500/30">
                        <X size={18} /> Tolak
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        </section>

        <section>
          <div className="flex items-center justify-between mb-4">
            <h2 className="h3 font-bold flex items-center gap-2">
              <AlertTriangle className="text-amber-500" size={20} /> Sinyal Koreksi
            </h2>
            {signals.length > 0 && (
              <span className={`caption font-bold px-2.5 py-1 rounded-full ${t.bgCardSoft} ${t.textMuted}`}>
                {signals.length}
              </span>
            )}
          </div>
          {!loading && signals.length === 0 && <p className={t.textMuted}>Belum ada sinyal koreksi.</p>}

          <div className="space-y-4">
            {signals.map(signal => (
              <div key={signal.id} className={`${t.bgCardSoft} border ${t.border} p-4 rounded-2xl flex justify-between items-center`}>
                <div>
                  <h3 className="font-bold">{signal.foodName}</h3>
                  <p className={`caption ${t.textMuted}`}>
                    Dilaporkan {signal.count} kali
                  </p>
                  <p className="text-base mt-1">
                    <span className="line-through text-red-400 opacity-70">{signal.oldKcal} kkal</span>
                    <span className="mx-2 text-slate-400">→</span>
                    <span className="text-green-500 font-bold">{signal.newKcal} kkal</span>
                  </p>
                </div>
                <button onClick={() => handleDeleteSignal(signal.id)} className="min-h-[42px] min-w-[42px] flex items-center justify-center p-2 rounded-xl bg-red-500/20 text-red-400 hover:bg-red-500/30" aria-label="Hapus sinyal">
                  <X size={20} />
                </button>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
