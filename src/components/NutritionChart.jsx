import React, { useMemo, useState, useRef, useEffect, useCallback } from 'react';
import { ComposedChart, Bar, Line, XAxis, YAxis, Tooltip, ResponsiveContainer, ReferenceLine, Cell } from 'recharts';
import { getLocalYMD } from '../data/constants';
import { formatNumber } from '../utils/numberFormat';
import { computeDayTotals, calcTEF, calcDynamicTarget, computeDaySummary } from '../data/nutrition';
import { extractLyfitDay } from '../utils/lyfitSync';
import { resolveBcp47Locale } from '../utils/i18n';
import { centerOnClick } from '../utils/stripCenter';

const NutritionChart = ({ t, theme, lang, daysMap = {}, lyfitYearData, lyfitToday, targets = {}, profile, soundEnabled, playSoundEffect, onPointClick, language }) => {
  const chartMetricsList = [
      { key: 'calories', label: 'Kalori', color: theme === 'dark' ? '#22c55e' : '#16a34a', type: 'grouped',
        subMetrics: [
            { key: 'nutritionCalories', label: 'Dimakan', color: theme === 'dark' ? '#22c55e' : '#16a34a' },
            { key: 'activityCalories', label: 'Dibakar', color: theme === 'dark' ? '#38bdf8' : '#0284c7' }
        ]
      },
      { key: 'delta', label: 'Delta', color: theme === 'dark' ? '#22c55e' : '#16a34a', type: 'single' },
      { key: 'protein', label: 'Protein', color: theme === 'dark' ? '#22c55e' : '#16a34a', type: 'single' },
      { key: 'carbs', label: 'Karbo', color: theme === 'dark' ? '#eab308' : '#d97706', type: 'single' },
      { key: 'fat', label: 'Lemak', color: theme === 'dark' ? '#f87171' : '#dc2626', type: 'single' }
  ];

  const [activeMetric, setActiveMetric] = useState('calories');

  const toggleChartMetric = (key) => {
      if (playSoundEffect && soundEnabled) playSoundEffect('click', soundEnabled);
      setActiveMetric(key);
  };

  const multiChartData = useMemo(() => {
      const data = [];
      const bioEntries = [];
      const todayStr = getLocalYMD(new Date());
      Object.keys(daysMap).forEach(dateStr => {
          if (dateStr <= todayStr) {
              bioEntries.push({ dateStr, dayData: daysMap[dateStr] });
          }
      });
      bioEntries.sort((a, b) => a.dateStr.localeCompare(b.dateStr));

      bioEntries.forEach(entry => {
          const d = new Date(entry.dateStr);
          const lyfitDay = entry.dateStr === todayStr ? (lyfitToday || extractLyfitDay(lyfitYearData, entry.dateStr)) : extractLyfitDay(lyfitYearData, entry.dateStr);
          const dayTargets = entry.dateStr >= todayStr ? targets : (entry.dayData?.targetSnapshot?.kcal ? entry.dayData.targetSnapshot : targets);

          const summary = computeDaySummary({
            day: entry.dayData,
            targets: dayTargets,
            lyfitDay,
            profile,
            logymUser: true,
          });

          let delta = null;
          if (summary.eatenKcal > 0 && summary.burnedTotal > 0) {
             delta = summary.netDelta;
          }

          data.push({
              name: d.toLocaleDateString(lang?.locale || resolveBcp47Locale(language), { day: 'numeric', month: 'short' }),
              dateFull: entry.dateStr,
              nutritionCalories: summary.eatenKcal > 0 ? Math.round(summary.eatenKcal) : null,
              activityCalories: summary.burnedTotal > 0 ? Math.round(summary.burnedTotal) : null,
              delta: delta != null ? Math.round(delta) : null,
              protein: summary.totals.protein > 0 ? Math.round(summary.totals.protein) : null,
              fat: summary.totals.fat > 0 ? Math.round(summary.totals.fat) : null,
              carbs: summary.totals.carbs > 0 ? Math.round(summary.totals.carbs) : null,
              targetCalories: summary.targetKcal ? Math.round(summary.targetKcal) : null,
              targetProtein: summary.targets?.protein ? Math.round(summary.targets.protein) : null,
              targetFat: summary.targets?.fat ? Math.round(summary.targets.fat) : null,
              targetCarbs: summary.targets?.carbs ? Math.round(summary.targets.carbs) : null,
              targetDelta: summary.programDelta != null ? Math.round(summary.programDelta) : null,
          });
      });
      return data;
  }, [daysMap, lyfitYearData, lyfitToday, targets, profile, lang?.locale, language]);

  const scrollRef = useRef(null);

  // Pinch-to-zoom logic
  const [pointWidth, setPointWidth] = useState(45);
  const pinchStartDistRef = useRef(null);
  const initialPointWidthRef = useRef(pointWidth);
  const touchState = useRef({ initialDist: 0, initialPointWidth: 45, pinchRatio: 0, scrollRelCenterX: 0 });
  const scrollTarget = useRef(null);

  const scrollToRight = useCallback(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
    }
  }, []);

  // Auto scroll mentok ke kanan (menampilkan hari ini / data terbaru)
  useEffect(() => {
    if (multiChartData.length > 0) {
      scrollToRight();
      const t1 = setTimeout(scrollToRight, 50);
      const t2 = setTimeout(scrollToRight, 150);
      const raf = requestAnimationFrame(scrollToRight);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
        cancelAnimationFrame(raf);
      };
    }
  }, [multiChartData, activeMetric, scrollToRight]);

  const [yDomain, setYDomain] = useState(['auto', 'auto']);
  const pointWidthRef = useRef(pointWidth);
  useEffect(() => { pointWidthRef.current = pointWidth; }, [pointWidth]);
  const rafRef = useRef(null);

  const updateYDomain = useCallback(() => {
      if (!scrollRef.current || multiChartData.length === 0) return;
      const { scrollLeft, clientWidth } = scrollRef.current;
      const pw = pointWidthRef.current;
      
      const startIndex = Math.max(0, Math.floor(scrollLeft / pw));
      const endIndex = Math.min(multiChartData.length - 1, Math.ceil((scrollLeft + clientWidth) / pw));
      const visibleData = multiChartData.slice(startIndex, endIndex + 1);
      
      let min = Infinity;
      let max = -Infinity;
      const activeObj = chartMetricsList.find(m => m.key === activeMetric);

      const findMinMax = (dataList) => {
          dataList.forEach(d => {
              if (activeObj.type === 'single') {
                  let val = d[activeMetric];
                  if (val !== null && val !== undefined) {
                      if (val < min) min = val;
                      if (val > max) max = val;
                  }
              } else {
                  activeObj.subMetrics.forEach(sub => {
                      let val = d[sub.key];
                      if (val !== null && val !== undefined) {
                          if (val < min) min = val;
                          if (val > max) max = val;
                      }
                  });
              }
          });
      };

      findMinMax(visibleData);
      if (min === Infinity || max === -Infinity) findMinMax(multiChartData);

      if (min !== Infinity && max !== -Infinity) {
          let maxTargetInView = 0;
          visibleData.forEach(d => {
             if (activeMetric === 'calories' && d.targetCalories > maxTargetInView) maxTargetInView = d.targetCalories;
             if (activeMetric === 'protein' && d.targetProtein > maxTargetInView) maxTargetInView = d.targetProtein;
             if (activeMetric === 'fat' && d.targetFat > maxTargetInView) maxTargetInView = d.targetFat;
             if (activeMetric === 'carbs' && d.targetCarbs > maxTargetInView) maxTargetInView = d.targetCarbs;
             const tVal = d[`target${activeMetric.charAt(0).toUpperCase() + activeMetric.slice(1)}`];
             if (tVal > maxTargetInView) maxTargetInView = tVal;
          });

          if (activeMetric === 'delta') {
              let maxAbsTargetDelta = 0;
              visibleData.forEach(d => {
                 if (d.targetDelta != null && Math.abs(d.targetDelta) > maxAbsTargetDelta) maxAbsTargetDelta = Math.abs(d.targetDelta);
              });
              const visibleDeltas = visibleData.map(d => d.delta).filter(v => v !== null && v !== undefined);
              const maxVisible = visibleDeltas.length > 0 ? Math.max(...visibleDeltas.map(Math.abs)) : 0;
              const absMax = Math.max(maxVisible, maxAbsTargetDelta, 100);
              const upper = Math.ceil((absMax * 1.35) / 50) * 50;
              setYDomain([-upper, upper]);
          } else {
              const effectiveMax = Math.max(max, maxTargetInView);
              const effectiveDiff = effectiveMax - (min < 0 ? 0 : min);
              const upper = effectiveMax + effectiveDiff * 0.15 || effectiveMax * 1.1;
              setYDomain([0, upper === 0 ? 100 : upper]);
          }
      }
  }, [multiChartData, activeMetric, pointWidth]);

  const handleScroll = () => {
      if (!rafRef.current) {
          rafRef.current = requestAnimationFrame(() => {
              updateYDomain();
              rafRef.current = null;
          });
      }
  };

  useEffect(() => {
      updateYDomain();
  }, [updateYDomain]);

  const handleTouchStart = (e) => {
      if (e.touches.length === 2) {
          const dist = Math.hypot(
              e.touches[0].clientX - e.touches[1].clientX,
              e.touches[0].clientY - e.touches[1].clientY
          );
          pinchStartDistRef.current = dist;
          initialPointWidthRef.current = pointWidth;
      }
  };

  const handleTouchMove = (e) => {
      if (e.touches.length === 2 && pinchStartDistRef.current) {
          const dist = Math.hypot(
              e.touches[0].clientX - e.touches[1].clientX,
              e.touches[0].clientY - e.touches[1].clientY
          );
          const scale = dist / pinchStartDistRef.current;
          const newWidth = Math.min(100, Math.max(20, initialPointWidthRef.current * scale));
          setPointWidth(newWidth);
      }
  };

  const chartWidth = Math.max(multiChartData.length * pointWidth, 300);

  useEffect(() => {
      if (scrollRef.current) {
          scrollRef.current.scrollLeft = scrollRef.current.scrollWidth;
      }
  }, [multiChartData.length]);

  const activeObj = chartMetricsList.find(m => m.key === activeMetric);

  return (
    <div className="p-5">
         <div ref={scrollRef} 
              onScroll={handleScroll}
              onTouchStartCapture={handleTouchStart} 
              onTouchMoveCapture={handleTouchMove}
              onTouchEndCapture={() => { pinchStartDistRef.current = null; }}
              className="w-full overflow-x-auto scrollbar-hide mb-4 touch-pan-x pt-2" 
              style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y' }}>
             <div style={{ width: `${chartWidth}px`, height: '280px' }} className="cursor-crosshair relative">
                 <svg className="absolute inset-0 w-full h-full pointer-events-none z-0" style={{ padding: '10px 0 30px 0' }}>
                     {[0, 25, 50, 75, 100].map((pct, i) => (
                         <line key={i} x1="0" y1={`${pct}%`} x2="100%" y2={`${pct}%`} stroke={theme === 'dark' ? '#3f3f46' : '#cbd5e1'} strokeDasharray="3 3" strokeWidth="1" />
                     ))}
                 </svg>

                 <ComposedChart 
                    width={chartWidth}
                    height={280}
                    data={multiChartData} 
                    style={{ outline: 'none' }}
                    onClick={(e) => {
                        if(e && e.activePayload && e.activePayload.length > 0) {
                            onPointClick(e.activePayload[0].payload.dateFull);
                        }
                    }}
                 >
                    <defs>
                        {chartMetricsList.map(metric => (
                            metric.type === 'single' ? (
                                <linearGradient key={metric.key} id={`gradient-${metric.key}`} x1="0" y1="0" x2="0" y2="1">
                                    <stop offset="5%" stopColor={metric.color} stopOpacity={1}/>
                                    <stop offset="95%" stopColor={metric.color} stopOpacity={0.3}/>
                                </linearGradient>
                            ) : (
                                metric.subMetrics.map(sub => (
                                    <linearGradient key={sub.key} id={`gradient-${sub.key}`} x1="0" y1="0" x2="0" y2="1">
                                        <stop offset="5%" stopColor={sub.color} stopOpacity={1}/>
                                        <stop offset="95%" stopColor={sub.color} stopOpacity={0.3}/>
                                    </linearGradient>
                                ))
                            )
                        ))}
                    </defs>
                    <Tooltip 
                       cursor={{ fill: theme === 'dark' ? '#27272a' : '#f4f4f5' }} 
                       content={({ active, payload, label }) => {
                           if (!active || !payload || !payload.length) return null;
                           return (
                               <div 
                                   style={{ 
                                       backgroundColor: theme === 'dark' ? '#18181b' : '#ffffff', 
                                       borderRadius: '16px', 
                                       border: '1px solid ' + (t?.border || (theme === 'dark' ? '#27272a' : '#e4e4e7')), 
                                       padding: '10px 14px', 
                                       fontSize: '11px', 
                                       fontWeight: 'bold', 
                                       boxShadow: '0 10px 25px -5px rgb(0 0 0 / 0.2)' 
                                   }}
                               >
                                   <div style={{ color: theme === 'dark' ? '#a1a1aa' : '#71717a', marginBottom: '4px', fontSize: '10px', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                                       {label}
                                   </div>
                                   {payload.map((item, idx) => {
                                       let name = item.name;
                                       let formattedVal = '';
                                       let color = item.color;

                                       if (item.dataKey === 'delta') {
                                           name = 'Delta';
                                           formattedVal = `${item.value > 0 ? '+' : ''}${formatNumber(Math.round(item.value), language, 0)} kkal`;
                                           color = item.value >= 0 
                                               ? (theme === 'dark' ? '#4ade80' : '#059669') 
                                               : (theme === 'dark' ? '#f87171' : '#dc2626');
                                       } else if (item.dataKey === 'targetDelta') {
                                           name = 'Target Delta';
                                           formattedVal = `${item.value > 0 ? '+' : ''}${formatNumber(Math.round(item.value), language, 0)} kkal`;
                                           color = theme === 'dark' ? '#facc15' : '#ca8a04';
                                       } else if (item.dataKey === 'nutritionCalories') {
                                           name = 'Dimakan';
                                           formattedVal = `${formatNumber(Math.round(item.value), language, 0)} kkal`;
                                           color = theme === 'dark' ? '#4ade80' : '#059669';
                                       } else if (item.dataKey === 'activityCalories') {
                                           name = 'Dibakar';
                                           formattedVal = `${formatNumber(Math.round(item.value), language, 0)} kkal`;
                                           color = theme === 'dark' ? '#60a5fa' : '#2563eb';
                                       } else if (item.dataKey === 'targetCalories') {
                                           name = 'Target Kalori';
                                           formattedVal = `${formatNumber(Math.round(item.value), language, 0)} kkal`;
                                           color = theme === 'dark' ? '#facc15' : '#ca8a04';
                                       } else {
                                           let unit = (activeMetric === 'calories' || activeMetric === 'delta') ? ' kkal' : ' g';
                                           formattedVal = `${formatNumber(Math.round(item.value), language, 0)}${unit}`;
                                           if (item.dataKey && item.dataKey.startsWith('target')) {
                                               color = theme === 'dark' ? '#facc15' : '#ca8a04';
                                           } else if (activeMetric === 'protein') {
                                               color = theme === 'dark' ? '#4ade80' : '#16a34a';
                                           } else if (activeMetric === 'fat') {
                                               color = theme === 'dark' ? '#f87171' : '#dc2626';
                                           } else if (activeMetric === 'carbs') {
                                               color = theme === 'dark' ? '#fbbf24' : '#d97706';
                                           }
                                       }

                                       return (
                                           <div key={idx} style={{ marginTop: '4px', color: color || (theme === 'dark' ? '#f4f4f5' : '#09090b') }}>
                                               {name} : {formattedVal}
                                           </div>
                                       );
                                   })}
                               </div>
                           );
                       }}
                    />
                    <XAxis dataKey="name" stroke={theme === 'dark' ? '#a1a1aa' : '#64748b'} fontSize={10} tickLine={false} axisLine={false} />
                    <YAxis domain={yDomain} hide={true} />
                    
                    {activeMetric === 'calories' && (
                        <Line type="bumpX" dataKey="targetCalories" stroke={theme === 'dark' ? '#facc15' : '#eab308'} strokeWidth={2} dot={false} isAnimationActive={false} />
                    )}
                    {activeMetric === 'protein' && (
                        <Line type="bumpX" dataKey="targetProtein" stroke={theme === 'dark' ? '#facc15' : '#eab308'} strokeWidth={2} dot={false} isAnimationActive={false} />
                    )}
                    {activeMetric === 'fat' && (
                        <Line type="bumpX" dataKey="targetFat" stroke={theme === 'dark' ? '#facc15' : '#eab308'} strokeWidth={2} dot={false} isAnimationActive={false} />
                    )}
                    {activeMetric === 'carbs' && (
                        <Line type="bumpX" dataKey="targetCarbs" stroke={theme === 'dark' ? '#facc15' : '#eab308'} strokeWidth={2} dot={false} isAnimationActive={false} />
                    )}
                    {activeMetric === 'delta' && (
                        <>
                            <ReferenceLine y={0} stroke={theme === 'dark' ? '#52525b' : '#d4d4d8'} strokeWidth={1} strokeDasharray="3 3" />
                            <Line type="bumpX" dataKey="targetDelta" stroke={theme === 'dark' ? '#facc15' : '#eab308'} strokeWidth={2} dot={false} isAnimationActive={false} />
                        </>
                    )}

                    {activeMetric === 'delta' ? (
                        <Bar 
                            dataKey="delta" 
                            name="Delta" 
                            fill={theme === 'dark' ? '#3daa5c' : '#059669'}
                            radius={[50, 50, 0, 0]}
                            isAnimationActive={false} 
                            maxBarSize={28}
                        >
                            {multiChartData.map((entry, index) => (
                                <Cell 
                                    key={`cell-${index}`} 
                                    fill={entry.delta >= 0 
                                      ? (theme === 'dark' ? '#3daa5c' : '#059669') 
                                      : (theme === 'dark' ? '#cd4a4a' : '#dc2626')} 
                                />
                            ))}
                        </Bar>
                    ) : activeObj.type === 'single' ? (
                        <Bar 
                            dataKey={activeMetric} 
                            name={activeObj.label} 
                            fill={`url(#gradient-${activeMetric})`}
                            radius={[50, 50, 0, 0]} 
                            isAnimationActive={false} 
                            maxBarSize={30}
                        />
                    ) : (
                        activeObj.subMetrics.map(sub => (
                            <Bar 
                                key={sub.key}
                                dataKey={sub.key} 
                                name={sub.label} 
                                fill={`url(#gradient-${sub.key})`}
                                radius={[50, 50, 0, 0]} 
                                isAnimationActive={false}
                                maxBarSize={15}
                            />
                        ))
                    )}
                 </ComposedChart>
             </div>
         </div>
         
         <div onClick={centerOnClick} className="flex gap-2 overflow-x-auto pb-4 hide-scrollbar snap-x" style={{ WebkitOverflowScrolling: 'touch' }}>
            {chartMetricsList.map(metric => {
                const isActive = activeMetric === metric.key;
                return (
                    <button key={metric.key} onClick={() => toggleChartMetric(metric.key)} className="min-h-[42px] px-3.5 py-1.5 rounded-full caption font-bold transition-colors border active:scale-95 whitespace-nowrap snap-start flex items-center justify-center" style={{ backgroundColor: isActive ? metric.color : 'transparent', borderColor: metric.color, color: isActive ? '#fff' : metric.color, opacity: isActive ? 1 : 0.7 }}>
                        {metric.label}
                    </button>
                )
            })}
         </div>
    </div>
  );
};

export default NutritionChart;
