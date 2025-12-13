import React, { useState, useEffect, useMemo } from 'react';
import { Search, ChevronRight, Calculator, Info, ArrowLeft, CheckCircle2, LayoutGrid, ThumbsUp, ThumbsDown, BarChart3, AlertCircle, TrendingDown, TrendingUp, ChevronUp, ChevronDown, Layers, DollarSign } from 'lucide-react';

/**
 * 费率曲线图表组件
 */
const FeeCurveChart = () => {
  const width = 300;
  const height = 120;
  const points = [];
  for (let x = 0; x <= width; x += 5) {
    const p = x / width;
    const y = 4 * p * (1 - p);
    const plotY = height - (y * (height - 20)) - 10;
    points.push(`${x},${plotY}`);
  }
  const pathData = `M ${points.join(' L ')}`;

  return (
    <div className="w-full bg-white/80 backdrop-blur-sm rounded-3xl shadow-sm border border-stone-100 p-6 flex flex-col items-center transition-all duration-300 hover:shadow-md">
      <h3 className="text-stone-500 font-bold text-xs uppercase tracking-widest mb-4 flex items-center gap-2">
        <BarChart3 size={14} /> Normalized Fee-Rate Curve
      </h3>
      <div className="relative w-full max-w-[300px]">
        <svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} className="overflow-visible">
          <line x1="0" y1={height} x2={width} y2={height} stroke="#e5e5e5" strokeWidth="2" />
          <line x1="0" y1="0" x2="0" y2={height} stroke="#e5e5e5" strokeWidth="2" />
          <line x1={width/2} y1="0" x2={width/2} y2={height} stroke="#f5f5f5" strokeDasharray="4 4" />
          <text x={width/2} y={height + 15} textAnchor="middle" fontSize="10" fill="#a8a29e">0.5</text>
          <text x="0" y={height + 15} textAnchor="middle" fontSize="10" fill="#a8a29e">0</text>
          <text x={width} y={height + 15} textAnchor="middle" fontSize="10" fill="#a8a29e">1.0</text>
          <path d={`${pathData} L ${width},${height} L 0,${height} Z`} fill="url(#gradient)" opacity="0.2" />
          <path d={pathData} fill="none" stroke="#f97316" strokeWidth="3" strokeLinecap="round" />
          <defs>
            <linearGradient id="gradient" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f97316" />
              <stop offset="100%" stopColor="#fff7ed" />
            </linearGradient>
          </defs>
          <circle cx={width/2} cy="10" r="4" fill="#f97316" />
          <rect x={width/2 - 40} y="-20" width="80" height="20" rx="4" fill="#fff" stroke="#fdba74" />
          <text x={width/2} y="-6" textAnchor="middle" fontSize="10" fontWeight="bold" fill="#ea580c">Max Fee Rate</text>
        </svg>
      </div>
      <p className="text-[10px] text-stone-400 mt-6 text-center max-w-xs leading-relaxed">
        费率随概率分布呈抛物线变化。当预测概率接近 50% 时不确定性最大，费率最高。
      </p>
    </div>
  );
};

/**
 * 深度费率计算核心逻辑 (基于 Shares 计算)
 */
const calculateFeesWithDepth = (quantityStr, orderBook) => {
  const K = 0.080;
  const MIN_FEE = 0.5;
  const REFERRAL_DISCOUNT = 0.10;
  const DISCOUNT_FACTOR = 1 - REFERRAL_DISCOUNT;

  let remainingShares = parseFloat(quantityStr);
  
  if (isNaN(remainingShares) || remainingShares <= 0) {
    return { valid: false, fee: 0, rate: 0, rawFee: 0, layersUsed: 0, totalNotional: 0 };
  }

  let totalFee = 0;
  let totalNotional = 0;
  let layersUsed = 0;
  let lastPrice = 0;

  for (const ask of orderBook) {
    const price = parseFloat(ask.price);
    const size = parseFloat(ask.size);
    
    if (isNaN(price) || isNaN(size)) continue;
    lastPrice = price; 
    
    const filledSharesInThisLayer = Math.min(remainingShares, size);
    const layerNotional = filledSharesInThisLayer * price;
    totalNotional += layerNotional;

    const layerRate = K * price * (1 - price) * DISCOUNT_FACTOR;
    totalFee += layerNotional * layerRate;
    
    remainingShares -= filledSharesInThisLayer;
    layersUsed++;

    if (remainingShares <= 0.000001) break; 
  }

  if (remainingShares > 0) {
    const overflowNotional = remainingShares * lastPrice;
    totalNotional += overflowNotional;
    const overflowRate = K * lastPrice * (1 - lastPrice) * DISCOUNT_FACTOR;
    totalFee += overflowNotional * overflowRate;
  }

  const effectiveRate = totalNotional > 0 ? totalFee / totalNotional : 0;
  const finalFee = Math.max(totalFee, MIN_FEE);

  return {
    valid: true,
    fee: finalFee,
    rate: effectiveRate,
    rawFee: totalFee,
    totalNotional: totalNotional,
    isMinFee: finalFee === MIN_FEE && totalFee < MIN_FEE,
    layersUsed: layersUsed,
    depthExhausted: remainingShares > 0
  };
};

// API 配置 - 自动检测环境
const API_BASE_URL = import.meta.env.DEV
  ? 'http://localhost:5000/api'  // 开发环境
  : '/api';  // 生产环境（Vercel）

export default function App() {
  const [step, setStep] = useState(1);
  const [marketName, setMarketName] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [selectedMarket, setSelectedMarket] = useState(null);
  const [selectedSubMarket, setSelectedSubMarket] = useState(null);
  const [selectedOutcome, setSelectedOutcome] = useState(null);
  const [selectedTokenId, setSelectedTokenId] = useState(null);

  const [sell1, setSell1] = useState('0.65');
  const [shares, setShares] = useState('1000');
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  // 真实订单簿数据（从 API 获取）
  const [realAsks, setRealAsks] = useState([]);

  // 用于显示的订单簿数据（带深度百分比）
  const displayAsks = useMemo(() => {
    if (realAsks.length === 0) {
      // 没有数据时返回空数组
      return [];
    }

    // 使用真实数据
    const maxSize = Math.max(...realAsks.map(d => parseFloat(d.size)));
    return realAsks.map((d, idx) => ({
      price: parseFloat(d.price).toFixed(2),
      size: parseFloat(d.size),
      depthPercent: (parseFloat(d.size) / maxSize) * 100,
      isInput: idx === 0  // 第一档（卖一）可编辑
    }));
  }, [realAsks]);

  // 计算费用（使用真实订单簿）
  useEffect(() => {
    setResult(calculateFeesWithDepth(shares, displayAsks));
  }, [shares, displayAsks]);

  // 调整价格
  const adjustPrice = (delta) => {
    setSell1(prev => {
      const val = parseFloat(prev) || 0;
      const newVal = Math.min(Math.max(val + delta, 0.01), 0.99);
      return newVal.toFixed(2);
    });
  };

  // 搜索市场（从数据库 API 查询）
  const handleSearch = async (e) => {
    e.preventDefault();
    if (!marketName.trim()) return;

    setLoading(true);
    setError(null);

    try {
      // 调用搜索 API
      const response = await fetch(`${API_BASE_URL}/search?q=${encodeURIComponent(marketName)}`);
      const data = await response.json();

      if (!data.success) {
        setError(data.error || '搜索失败');
        return;
      }

      if (data.results.length === 0) {
        setError('未找到匹配的市场，请尝试其他关键词');
        return;
      }

      setSearchResults(data.results);

      // 智能跳转：如果只有一个结果，直接进入该市场
      if (data.results.length === 1) {
        const market = data.results[0];
        setSelectedMarket(market);

        // 如果有子市场，进入子市场选择
        if (market.child_markets && market.child_markets.length > 0) {
          setStep(2.5);
        } else {
          // 没有子市场，进入 Yes/No 选择
          setSelectedSubMarket(null);
          setStep(2.5);
        }
      } else {
        // 多个结果，显示列表让用户选择
        setStep(2);
      }
    } catch (err) {
      setError(`网络错误: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // 选择主市场
  const handleMarketSelect = (market) => {
    setSelectedMarket(market);

    // 如果有子市场，进入子市场选择
    if (market.child_markets && market.child_markets.length > 0) {
      setStep(2.5);
    } else {
      // 如果没有子市场，直接进入 Yes/No 选择
      setSelectedSubMarket(null);
      setStep(2.5);
    }
  };

  // 选择子市场
  const handleSubMarketSelect = (subMarket) => {
    setSelectedSubMarket(subMarket);
    setStep(3);
  };

  // 选择 Yes/No 并获取订单簿
  const handleOutcomeSelect = async (outcome) => {
    setSelectedOutcome(outcome);
    setLoading(true);
    setError(null);

    try {
      // 确定使用哪个 token_id
      let tokenId;
      if (selectedSubMarket) {
        // 如果选择了子市场，使用子市场的 token
        tokenId = outcome === 'Yes' ? selectedSubMarket.yes_token_id : selectedSubMarket.no_token_id;
      } else {
        // 如果没有子市场，使用主市场的 token
        tokenId = outcome === 'Yes' ? selectedMarket.yes_token_id : selectedMarket.no_token_id;
      }

      setSelectedTokenId(tokenId);

      // 调用 API 获取订单簿
      const response = await fetch(`${API_BASE_URL}/orderbook?token_id=${tokenId}`);
      const data = await response.json();

      if (!data.success) {
        setError(data.error || '获取订单簿失败');
        setStep(3);
        return;
      }

      // 设置真实订单簿数据（卖一到卖五）
      const asks = data.orderbook.asks || [];
      setRealAsks(asks);

      // 如果有数据，设置卖一价格
      if (asks.length > 0) {
        setSell1(parseFloat(asks[0].price).toFixed(2));
      }

      setStep(3);
    } catch (err) {
      setError(`获取订单簿失败: ${err.message}`);
      setStep(3);
    } finally {
      setLoading(false);
    }
  }

  // 重置所有状态
  const handleReset = () => {
    setStep(1);
    setMarketName('');
    setSell1('0.65');
    setSearchResults([]);
    setSelectedMarket(null);
    setSelectedSubMarket(null);
    setSelectedOutcome(null);
    setSelectedTokenId(null);
    setRealAsks([]);
    setError(null);
  };

  // 返回市场选择
  const handleBackToMarketSelect = () => {
    setStep(2);
    setSelectedMarket(null);
    setSelectedSubMarket(null);
    setSelectedOutcome(null);
    setRealAsks([]);
  };

  // 返回子市场选择
  const handleBackToSubMarketSelect = () => {
    setStep(2.5);
    setSelectedSubMarket(null);
    setSelectedOutcome(null);
    setRealAsks([]);
  };

  // 返回 Yes/No 选择
  const handleBackToOutcomeSelect = () => {
    setStep(3);
    setSelectedOutcome(null);
    setRealAsks([]);
  };

  return (
    <div className="h-screen overflow-hidden flex flex-col">
      {/* 顶部导航 */}
      <nav className="px-6 py-4 flex-shrink-0 flex justify-between items-center max-w-5xl mx-auto w-full">
        <div className="flex items-center gap-2 text-orange-600 font-bold text-xl tracking-tight cursor-pointer hover:opacity-80 transition-opacity" onClick={handleReset}>
          <div className="w-8 h-8 bg-gradient-to-br from-orange-400 to-orange-600 rounded-lg flex items-center justify-center text-white shadow-lg shadow-orange-200/50">
            <LayoutGrid size={18} />
          </div>
          Opinfees
        </div>
      </nav>

      {/* 主体内容 */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 flex flex-col justify-center overflow-hidden pb-4">
        
        {/* Step 1: 搜索框 */}
        {step === 1 && (
          <div className="w-full max-w-lg mx-auto animate-fade-in flex flex-col items-center">
            <div className="text-center mb-8 w-full">
              <h1 className="text-4xl md:text-5xl font-extrabold text-stone-800 mb-3 tracking-tight">
                Opinfees
              </h1>
              <p className="text-stone-500 text-lg">输入预测市场名称，即刻分析潜在费率。</p>
            </div>

            <form onSubmit={handleSearch} className="relative group w-full mb-8">
              <div className="absolute inset-0 bg-orange-300 rounded-2xl blur opacity-20 group-hover:opacity-30 transition-opacity"></div>
              <div className="relative bg-white rounded-2xl shadow-xl shadow-orange-100/50 p-2 flex items-center border border-orange-100 focus-within:border-orange-300 focus-within:ring-4 focus-within:ring-orange-100 transition-all duration-300">
                <Search className="ml-4 text-orange-400 w-6 h-6" />
                <input
                  type="text"
                  value={marketName}
                  onChange={(e) => setMarketName(e.target.value)}
                  placeholder="输入市场名称 (例如: bitcoin)"
                  className="w-full p-4 text-lg outline-none text-stone-700 placeholder:text-stone-300 font-medium bg-transparent"
                  autoFocus
                  disabled={loading}
                />
                <button
                  type="submit"
                  disabled={!marketName || loading}
                  className="bg-stone-900 hover:bg-orange-500 disabled:bg-stone-300 text-white p-3 rounded-xl transition-all duration-300 shadow-lg active:scale-95 m-1"
                >
                  {loading ? (
                    <div className="w-6 h-6 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  ) : (
                    <ChevronRight size={24} />
                  )}
                </button>
              </div>
              {error && (
                <div className="mt-3 p-3 bg-red-50 border border-red-200 rounded-xl text-red-600 text-sm">
                  {error}
                </div>
              )}
            </form>
            
            <div className="w-full animate-fade-in-up" style={{animationDelay: '0.1s'}}>
              <FeeCurveChart />
            </div>
          </div>
        )}

        {/* Step 2: 市场选择（多个结果时显示"猜你想查"） */}
        {step === 2 && (
          <div className="w-full max-w-4xl mx-auto animate-fade-in-up">
            <div className="mb-6 text-center">
              <button onClick={() => setStep(1)} className="mb-3 inline-flex items-center text-stone-400 hover:text-orange-500 transition-colors">
                <ArrowLeft size={16} className="mr-1" /> 返回搜索
              </button>
              <h2 className="text-3xl font-bold text-stone-800 mb-2">
                <span className="text-orange-500">猜你想查</span> "{marketName}"
              </h2>
              <p className="text-stone-500">找到 {searchResults.length} 个相关市场，请选择：</p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[60vh] overflow-y-auto pr-2">
              {searchResults.map((market) => (
                <button
                  key={market.market_id}
                  onClick={() => handleMarketSelect(market)}
                  className="group relative bg-white hover:bg-orange-50 border-2 border-stone-100 hover:border-orange-300 rounded-2xl p-6 transition-all duration-300 hover:shadow-xl hover:-translate-y-1 text-left flex items-center justify-between"
                >
                  <div className="flex-1 pr-4">
                    <h3 className="text-lg font-bold text-stone-700 group-hover:text-orange-600 transition-colors break-words">
                      {market.market_title}
                    </h3>
                    {market.child_markets && market.child_markets.length > 0 && (
                      <p className="text-xs text-stone-400 mt-2">
                        {market.child_markets.length} 个子市场
                      </p>
                    )}
                  </div>
                  <div className="w-10 h-10 rounded-full bg-stone-50 group-hover:bg-white flex items-center justify-center text-stone-300 group-hover:text-orange-500 transition-colors">
                    <ChevronRight size={20} />
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Step 2.5: 子市场选择或 Yes/No 选择 */}
        {step === 2.5 && (
          <div className="w-full max-w-4xl mx-auto animate-fade-in-up">
            {selectedMarket && selectedMarket.child_markets && selectedMarket.child_markets.length > 0 ? (
              // 有子市场，显示子市场列表
              <div>
                <div className="mb-6 text-center">
                  <button onClick={handleBackToMarketSelect} className="mb-3 inline-flex items-center text-stone-400 hover:text-orange-500 transition-colors">
                    <ArrowLeft size={16} className="mr-1" /> 返回市场选择
                  </button>
                  <h2 className="text-3xl font-bold text-stone-800 mb-2">{selectedMarket.market_title}</h2>
                  <p className="text-stone-500">请选择子市场：</p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-h-[60vh] overflow-y-auto pr-2">
                  {selectedMarket.child_markets.map((subMarket) => (
                    <button
                      key={subMarket.market_id}
                      onClick={() => handleSubMarketSelect(subMarket)}
                      className="group relative bg-white hover:bg-orange-50 border-2 border-stone-100 hover:border-orange-300 rounded-2xl p-6 transition-all duration-300 hover:shadow-xl hover:-translate-y-1 text-left flex items-center justify-between"
                    >
                      <div className="flex-1 pr-4">
                        <h3 className="text-lg font-bold text-stone-700 group-hover:text-orange-600 transition-colors break-words">
                          {subMarket.market_title}
                        </h3>
                      </div>
                      <div className="w-10 h-10 rounded-full bg-stone-50 group-hover:bg-white flex items-center justify-center text-stone-300 group-hover:text-orange-500 transition-colors">
                        <ChevronRight size={20} />
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              // 没有子市场，直接显示 Yes/No 选择
              <div className="w-full max-w-lg mx-auto text-center">
                <button onClick={handleBackToMarketSelect} className="mb-6 inline-flex items-center text-stone-400 hover:text-orange-500 transition-colors">
                  <ArrowLeft size={16} className="mr-1" /> 返回市场选择
                </button>
                <h2 className="text-2xl font-bold text-stone-800 mb-2">{selectedMarket?.market_title}</h2>
                <p className="text-stone-500 mb-8">请选择您要预测的方向：</p>

                <div className="flex gap-6 justify-center">
                  <button
                    onClick={() => handleOutcomeSelect('Yes')}
                    disabled={loading}
                    className="group flex-1 bg-white hover:bg-green-50 border-2 border-stone-100 hover:border-green-500 rounded-3xl p-8 transition-all duration-300 hover:shadow-xl hover:-translate-y-1 flex flex-col items-center disabled:opacity-50"
                  >
                    <div className="w-16 h-16 rounded-full bg-green-100 text-green-500 flex items-center justify-center mb-4 group-hover:bg-green-500 group-hover:text-white transition-colors">
                      {loading ? (
                        <div className="w-8 h-8 border-2 border-green-500 border-t-transparent rounded-full animate-spin"></div>
                      ) : (
                        <ThumbsUp size={32} />
                      )}
                    </div>
                    <h3 className="text-xl font-bold text-stone-700 group-hover:text-green-600 transition-colors">Yes</h3>
                  </button>

                  <button
                    onClick={() => handleOutcomeSelect('No')}
                    disabled={loading}
                    className="group flex-1 bg-white hover:bg-red-50 border-2 border-stone-100 hover:border-red-500 rounded-3xl p-8 transition-all duration-300 hover:shadow-xl hover:-translate-y-1 flex flex-col items-center disabled:opacity-50"
                  >
                    <div className="w-16 h-16 rounded-full bg-red-100 text-red-500 flex items-center justify-center mb-4 group-hover:bg-red-500 group-hover:text-white transition-colors">
                      {loading ? (
                        <div className="w-8 h-8 border-2 border-red-500 border-t-transparent rounded-full animate-spin"></div>
                      ) : (
                        <ThumbsDown size={32} />
                      )}
                    </div>
                    <h3 className="text-xl font-bold text-stone-700 group-hover:text-red-600 transition-colors">No</h3>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Step 3: Yes/No 选择（选择子市场后） */}
        {step === 3 && !selectedOutcome && (
          <div className="w-full max-w-lg mx-auto animate-fade-in-up text-center">
            <button onClick={handleBackToSubMarketSelect} className="mb-6 inline-flex items-center text-stone-400 hover:text-orange-500 transition-colors">
              <ArrowLeft size={16} className="mr-1" /> 返回子市场选择
            </button>
            <h2 className="text-2xl font-bold text-stone-800 mb-2">{selectedSubMarket?.market_title}</h2>
            <p className="text-stone-500 mb-8">请选择您要预测的方向：</p>

            <div className="flex gap-6 justify-center">
              <button
                onClick={() => handleOutcomeSelect('Yes')}
                disabled={loading}
                className="group flex-1 bg-white hover:bg-green-50 border-2 border-stone-100 hover:border-green-500 rounded-3xl p-8 transition-all duration-300 hover:shadow-xl hover:-translate-y-1 flex flex-col items-center disabled:opacity-50"
              >
                <div className="w-16 h-16 rounded-full bg-green-100 text-green-500 flex items-center justify-center mb-4 group-hover:bg-green-500 group-hover:text-white transition-colors">
                  {loading ? (
                    <div className="w-8 h-8 border-2 border-green-500 border-t-transparent rounded-full animate-spin"></div>
                  ) : (
                    <ThumbsUp size={32} />
                  )}
                </div>
                <h3 className="text-xl font-bold text-stone-700 group-hover:text-green-600 transition-colors">Yes</h3>
              </button>

              <button
                onClick={() => handleOutcomeSelect('No')}
                disabled={loading}
                className="group flex-1 bg-white hover:bg-red-50 border-2 border-stone-100 hover:border-red-500 rounded-3xl p-8 transition-all duration-300 hover:shadow-xl hover:-translate-y-1 flex flex-col items-center disabled:opacity-50"
              >
                <div className="w-16 h-16 rounded-full bg-red-100 text-red-500 flex items-center justify-center mb-4 group-hover:bg-red-500 group-hover:text-white transition-colors">
                  {loading ? (
                    <div className="w-8 h-8 border-2 border-red-500 border-t-transparent rounded-full animate-spin"></div>
                  ) : (
                    <ThumbsDown size={32} />
                  )}
                </div>
                <h3 className="text-xl font-bold text-stone-700 group-hover:text-red-600 transition-colors">No</h3>
              </button>
            </div>
          </div>
        )}

        {/* Step 3: 订单薄与计算详情 */}
        {step === 3 && selectedOutcome && (
          <div className="w-full max-w-5xl mx-auto animate-fade-in-up h-full flex flex-col justify-center">

            <div className="mb-4 flex flex-col md:flex-row md:items-center justify-between gap-6 flex-shrink-0">
              <div className="flex items-center gap-5">
                <button
                  onClick={() => {
                    setSelectedOutcome(null);
                    setRealAsks([]);
                  }}
                  className="group p-2.5 bg-white border border-stone-200 shadow-sm hover:border-orange-300 hover:shadow-md rounded-2xl text-stone-400 hover:text-orange-500 transition-all duration-300 active:scale-95"
                >
                  <ArrowLeft size={20} className="group-hover:-translate-x-0.5 transition-transform" />
                </button>

                <div className="flex flex-col">
                  <div className="flex items-center gap-2 text-stone-400 text-xs font-semibold uppercase tracking-wider mb-0.5">
                    <span className="max-w-[120px] truncate">{selectedMarket?.market_title}</span>
                    {selectedSubMarket && (
                      <>
                        <ChevronRight size={12} className="opacity-50" />
                        <span className="max-w-[120px] truncate">{selectedSubMarket.market_title}</span>
                      </>
                    )}
                  </div>
                  <h2 className="text-2xl font-extrabold text-stone-800 tracking-tight leading-none">
                    {selectedOutcome === 'Yes' ? 'Yes' : 'No'}
                  </h2>
                </div>
              </div>
              
              <div className="flex gap-3">
                <div className="flex items-center bg-stone-50 rounded-2xl border border-stone-200 px-4 py-2 cursor-default select-none">
                  <span className="text-stone-400 text-xs font-bold uppercase tracking-wider mr-2">Est. Cost</span>
                  <div className="flex items-center">
                    <DollarSign size={14} className="text-stone-400 mr-0.5" />
                    <span className="font-mono text-lg text-stone-500 font-bold">
                      {result?.totalNotional ? result.totalNotional.toLocaleString(undefined, {minimumFractionDigits: 2, maximumFractionDigits: 2}) : '0.00'}
                    </span>
                  </div>
                </div>

                <div className="flex items-center bg-white rounded-2xl shadow-sm border border-stone-200 px-4 py-2 hover:border-orange-300 transition-colors group focus-within:ring-2 focus-within:ring-orange-100 focus-within:border-orange-400">
                  <span className="text-stone-400 text-xs font-bold uppercase tracking-wider mr-3 group-focus-within:text-orange-500 transition-colors">Shares (Qty)</span>
                  <div className="flex items-center">
                    <Layers size={16} className="text-stone-400 mr-2" />
                    <input 
                      type="number" 
                      value={shares}
                      onChange={(e) => setShares(e.target.value)}
                      className="w-28 outline-none font-mono text-xl text-stone-800 font-bold bg-transparent text-right"
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 flex-shrink min-h-0">
              
              {/* 左侧：专业级 Order Book */}
              <div className="md:col-span-5 bg-white rounded-3xl shadow-xl shadow-orange-100/50 border border-orange-50 overflow-hidden relative flex flex-col h-full">
                <div className="p-3 border-b border-stone-100 flex justify-between items-center bg-stone-50/50 flex-shrink-0">
                  <span className="font-bold text-stone-700 text-sm">Order Book</span>
                  <span className="text-[10px] text-orange-600 font-bold bg-orange-100 px-2 py-0.5 rounded-full">Asks Only</span>
                </div>
                
                <div className="grid grid-cols-3 px-5 py-2 text-[10px] text-stone-400 uppercase font-semibold flex-shrink-0">
                  <span>Price</span>
                  <span className="text-right">Size</span>
                  <span className="text-right">Total (USD)</span>
                </div>

                <div className="flex flex-col-reverse gap-[1px] bg-stone-50 pb-0.5 flex-shrink-0">
                  {displayAsks.length === 0 ? (
                    <div className="bg-white p-8 text-center">
                      <AlertCircle size={32} className="mx-auto text-orange-400 mb-3" />
                      <p className="text-stone-500 font-medium">API 繁忙，暂无订单簿数据</p>
                      <p className="text-stone-400 text-sm mt-2">请稍后重试</p>
                    </div>
                  ) : (
                    displayAsks.map((ask, idx) => (
                      <div key={idx} className="relative group bg-white h-8 hover:bg-stone-50 transition-colors overflow-hidden">
                      <div 
                        className="absolute top-0 right-0 bottom-0 bg-red-100/40 transition-all duration-500 ease-out"
                        style={{ width: `${ask.depthPercent}%` }}
                      ></div>
                      <div className="relative z-10 grid grid-cols-3 items-center px-5 h-full text-xs font-mono">
                        <div className="flex items-center font-bold">
                          {ask.isInput ? (
                            <div className="relative flex items-center group/input">
                              <input 
                                type="number" 
                                step="0.01" 
                                max="0.99" 
                                min="0.01"
                                value={sell1}
                                onChange={(e) => setSell1(e.target.value)}
                                className="w-14 bg-transparent text-red-600 border-b-2 border-dashed border-red-200 focus:border-solid focus:border-red-500 outline-none p-0 m-0 z-20 text-left font-bold transition-all"
                              />
                              <div className="flex flex-col ml-1 opacity-0 group-hover/input:opacity-100 transition-opacity">
                                <button 
                                  onClick={() => adjustPrice(0.01)}
                                  className="text-stone-300 hover:text-red-500 hover:bg-red-50 rounded leading-none p-0.5"
                                >
                                  <ChevronUp size={10} strokeWidth={4} />
                                </button>
                                <button 
                                  onClick={() => adjustPrice(-0.01)}
                                  className="text-stone-300 hover:text-red-500 hover:bg-red-50 rounded leading-none p-0.5"
                                >
                                  <ChevronDown size={10} strokeWidth={4} />
                                </button>
                              </div>
                            </div>
                          ) : (
                            <span className="text-red-600/70">{ask.price}</span>
                          )}
                        </div>
                        <div className="text-right text-stone-600">{parseInt(ask.size).toLocaleString()}</div>
                        <div className="text-right text-stone-400">{(ask.size * ask.price).toLocaleString(undefined, {maximumFractionDigits: 0})}</div>
                      </div>
                    </div>
                  ))
                  )}
                </div>

                <div className="bg-stone-50 py-1.5 text-center border-y border-stone-100 flex-shrink-0">
                  <p className="text-[10px] text-stone-400 font-mono tracking-wide">Spread 0.01 (0.5%)</p>
                </div>
                
                <div className="bg-stone-50 p-4 flex flex-col justify-between flex-grow">
                   <div className="flex flex-col gap-3 mb-auto pt-1">
                      <p className="text-[10px] text-stone-400 font-bold mb-1 border-b border-stone-200 pb-1 uppercase tracking-wider">Fee Mechanism</p>
                      
                      <div className="flex items-start gap-3 group">
                         <div className="mt-0.5 p-1.5 bg-white rounded-lg border border-stone-200 shadow-sm text-stone-400 group-hover:border-stone-300 group-hover:text-stone-600 transition-all">
                           <TrendingDown size={14} />
                         </div>
                         <div>
                            <p className="text-xs font-bold text-stone-700 mb-0.5">极端概率交易 (Extreme)</p>
                            <p className="text-[10px] text-stone-500 leading-snug">接近 0% 或 100%。确定性较高，风险溢价低，<strong>费率较低</strong></p>
                         </div>
                      </div>

                      <div className="flex items-start gap-3 group">
                         <div className="mt-0.5 p-1.5 bg-white rounded-lg border border-orange-200 shadow-sm text-orange-500 group-hover:bg-orange-50 transition-all">
                           <TrendingUp size={14} />
                         </div>
                         <div>
                            <p className="text-xs font-bold text-stone-700 mb-0.5">均衡交易 (Equilibrium)</p>
                            <p className="text-[10px] text-stone-500 leading-snug">50% 概率。不确定性最大，分歧最剧烈，<strong>费率最高</strong></p>
                         </div>
                      </div>
                   </div>

                   <div className="flex items-center justify-center gap-8 pt-3 border-t border-stone-200 mt-1">
                      <a href="https://twitter.com" target="_blank" rel="noreferrer" className="group flex items-center gap-2 text-stone-400 hover:text-stone-800 transition-colors p-2 rounded-full hover:bg-white hover:shadow-sm">
                        <svg viewBox="0 0 24 24" fill="currentColor" className="w-5 h-5">
                          <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                        </svg>
                      </a>
                      
                      <a href="#" target="_blank" rel="noreferrer" className="group flex items-center gap-2 text-stone-400 hover:text-orange-500 transition-colors p-2 rounded-full hover:bg-white hover:shadow-sm">
                         <LayoutGrid size={20} />
                      </a>
                   </div>
                </div>
              </div>

              {/* 右侧：计算结果面板 (gap-3) */}
              <div className="md:col-span-7 flex flex-col gap-3 min-h-0">
                
                <div className="bg-gradient-to-br from-stone-900 to-stone-800 rounded-3xl p-6 text-white relative overflow-hidden shadow-2xl flex-shrink-0 group">
                  <div className="absolute top-0 right-0 w-80 h-80 bg-orange-500 rounded-full mix-blend-overlay filter blur-[60px] opacity-20 translate-x-1/3 -translate-y-1/3 group-hover:opacity-30 transition-opacity duration-700"></div>
                  
                  <div className="relative z-10">
                    <h3 className="text-stone-400 text-sm font-bold uppercase tracking-widest mb-4 flex items-center gap-2">
                      <Calculator size={16} className="text-orange-500" /> Fee Analysis
                    </h3>

                    <div className="flex flex-col gap-4">
                      <div className="flex justify-between items-end border-b border-stone-700/50 pb-4">
                        <div>
                          <p className="text-stone-400 text-sm mb-1 font-medium">Effective Rate (有效费率)</p>
                          <div className="flex items-baseline gap-3">
                            <span className="text-4xl font-mono text-orange-300 tracking-tight font-bold">
                              {(result?.rate * 100).toFixed(3)}%
                            </span>
                            {result?.layersUsed > 1 && (
                              <span className="text-[10px] text-orange-200 bg-orange-500/20 px-2 py-0.5 rounded-full border border-orange-500/30 animate-pulse">
                                吃单 {result.layersUsed} 层 (含滑点)
                              </span>
                            )}
                          </div>
                          <div className="mt-2 flex flex-col gap-1 opacity-80">
                              <p className="text-[10px] text-stone-500 leading-tight">
                                Fee = max(price × quantity × topic_rate × p(1−p) × discount_factor, 0.5)
                              </p>
                              <p className="text-[10px] text-stone-400 font-mono leading-tight">
                                Fee = max(Notional × 8% × p(1-p) × 0.9, $0.5)
                              </p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-stone-400 text-sm mb-1 font-medium">Raw Calculation</p>
                          <p className="font-mono text-stone-300 text-lg">${result?.rawFee.toFixed(4)}</p>
                        </div>
                      </div>

                      <div className="flex justify-between items-center">
                        <div>
                          <p className="text-stone-300 text-lg font-medium">Total Fee Charged</p>
                          {result?.isMinFee && (
                            <span className="text-[10px] text-stone-900 bg-amber-400 px-2 py-0.5 rounded font-bold inline-flex items-center gap-1 mt-1">
                              <Info size={10} /> 触发 $0.5 低保
                            </span>
                          )}
                        </div>
                        <div className="text-6xl font-bold tracking-tighter text-transparent bg-clip-text bg-gradient-to-r from-white to-stone-300">
                          ${result?.fee.toFixed(2)}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-3xl p-5 shadow-lg shadow-orange-100/30 border border-orange-50 flex-1 relative overflow-hidden">
                  <h4 className="font-bold text-stone-700 mb-3 flex items-center gap-2">
                    <CheckCircle2 size={18} className="text-orange-500" />
                    注意事项 (Disclaimer)
                  </h4>
                  <ul className="space-y-3 text-sm text-stone-500">
                    <li className="flex gap-3 items-start">
                      <span className="w-1.5 h-1.5 rounded-full bg-orange-400 mt-1.5 flex-shrink-0"></span>
                      <span>
                        当前费率已包含<strong>实际市场深度</strong>。若交易额超过卖一深度，系统将自动计算滑点后的综合费用。
                      </span>
                    </li>
                    <li className="flex gap-3 items-start">
                      <span className="w-1.5 h-1.5 rounded-full bg-orange-400 mt-1.5 flex-shrink-0"></span>
                      <span>
                        计算为理论值，实际成交可能因其他因素产生偏差。
                      </span>
                    </li>
                    <li className="flex gap-3 items-center">
                      <span className="w-1.5 h-1.5 rounded-full bg-orange-400 flex-shrink-0"></span>
                      <div className="flex items-center gap-2">
                        <span>默认为拥有 10% 返佣</span>
                        
                        <div className="relative group/tooltip inline-flex items-center">
                          <AlertCircle 
                            size={16} 
                            className="text-orange-500 cursor-help hover:text-orange-600 transition-colors" 
                          />
                          <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-3 hidden group-hover/tooltip:block w-40 bg-white p-2 rounded-xl shadow-2xl border border-stone-100 animate-fade-in z-50">
                            <div className="w-full aspect-square bg-stone-900 rounded-lg overflow-hidden flex items-center justify-center relative">
                               <img 
                                 src="https://upload.wikimedia.org/wikipedia/commons/d/d0/QR_code_for_mobile_English_Wikipedia.svg" 
                                 alt="Scan for Rebate" 
                                 className="w-full h-full object-cover p-2 bg-white"
                               />
                               <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                                 <div className="w-12 h-12 bg-black rounded-full border-4 border-white flex items-center justify-center">
                                   <div className="w-1 h-6 bg-white rotate-45"></div>
                                   <div className="w-1 h-6 bg-white -rotate-45"></div>
                                 </div>
                               </div>
                            </div>
                            <p className="text-[10px] text-center mt-2 font-bold text-stone-600">扫码获取返佣</p>
                            <div className="absolute top-full left-1/2 -translate-x-1/2 -mt-1 border-8 border-transparent border-t-white"></div>
                          </div>
                        </div>
                      </div>
                    </li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}