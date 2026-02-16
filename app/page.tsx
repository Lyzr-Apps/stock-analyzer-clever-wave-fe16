'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import { callAIAgent } from '@/lib/aiAgent'
import type { AIAgentResponse } from '@/lib/aiAgent'
import { getSchedule, pauseSchedule, resumeSchedule, getScheduleLogs, cronToHuman } from '@/lib/scheduler'
import type { Schedule, ExecutionLog } from '@/lib/scheduler'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Switch } from '@/components/ui/switch'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { HiArrowTrendingUp, HiArrowTrendingDown, HiMinus } from 'react-icons/hi2'
import { FiActivity, FiClock, FiRefreshCw, FiBarChart2 } from 'react-icons/fi'
import { IoMdPause, IoMdPlay } from 'react-icons/io'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------
const AGENT_ID = '699317013f10687c1b733672'
const SCHEDULE_ID = '69931709399dfadeac3775ab'

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------
interface StockAlert {
  id: string
  price: number
  change: number
  changePercent: number
  volume: string
  analysis: string
  direction: string
  timestamp: string
}

// ---------------------------------------------------------------------------
// Sample data
// ---------------------------------------------------------------------------
const SAMPLE_ALERTS: StockAlert[] = [
  {
    id: 'sample-1',
    price: 425.52,
    change: 3.18,
    changePercent: 0.75,
    volume: '28.4M',
    analysis: 'MSFT is trading higher in early afternoon as cloud revenue expectations remain elevated. Azure growth continues to outpace the broader cloud market, and recent AI partnership announcements are attracting institutional interest.',
    direction: 'up',
    timestamp: '2026-02-16T14:30:00Z',
  },
  {
    id: 'sample-2',
    price: 422.34,
    change: -1.87,
    changePercent: -0.44,
    volume: '22.1M',
    analysis: 'MSFT pulled back slightly amid broader tech sector profit-taking. Volume remains below average, suggesting the dip is not conviction-driven. Support at the 420 level continues to hold firm.',
    direction: 'down',
    timestamp: '2026-02-16T14:20:00Z',
  },
  {
    id: 'sample-3',
    price: 424.21,
    change: 0.12,
    changePercent: 0.03,
    volume: '19.7M',
    analysis: 'MSFT is holding steady in a narrow range as the market digests macroeconomic data. No significant catalysts today. The stock is consolidating near its 20-day moving average.',
    direction: 'flat',
    timestamp: '2026-02-16T14:10:00Z',
  },
  {
    id: 'sample-4',
    price: 424.09,
    change: 5.42,
    changePercent: 1.29,
    volume: '35.6M',
    analysis: 'Strong upward move for MSFT following an analyst upgrade citing AI monetization momentum. Options activity is elevated with bullish call spreads dominating. Resistance at 430 is the next key level to watch.',
    direction: 'up',
    timestamp: '2026-02-16T14:00:00Z',
  },
]

// ---------------------------------------------------------------------------
// Response parser
// ---------------------------------------------------------------------------
function parseAgentResponse(result: AIAgentResponse): StockAlert | null {
  if (!result.success) return null

  let data: any = result.response?.result

  if (typeof data === 'string') {
    try {
      data = JSON.parse(data)
    } catch {
      return null
    }
  }

  if (data && typeof data === 'object') {
    if (typeof data.text === 'string') {
      try { data = JSON.parse(data.text) } catch { /* skip */ }
    }
    if (typeof data.response === 'string') {
      try { data = JSON.parse(data.response) } catch { /* skip */ }
    }
  }

  if ((!data || (typeof data === 'object' && Object.keys(data).length === 0)) && result.raw_response) {
    try { data = JSON.parse(result.raw_response) } catch { /* skip */ }
  }

  if ((!data || (typeof data === 'object' && Object.keys(data).length === 0)) && result.response?.message) {
    try { data = JSON.parse(result.response.message) } catch { /* skip */ }
  }

  if (!data || typeof data !== 'object') return null

  return {
    id: crypto.randomUUID(),
    price: Number(data.price) || 0,
    change: Number(data.change) || 0,
    changePercent: Number(data.changePercent) || 0,
    volume: String(data.volume || '0'),
    analysis: String(data.analysis || ''),
    direction: String(data.direction || 'flat'),
    timestamp: String(data.timestamp || new Date().toISOString()),
  }
}

function parseLogResponse(log: ExecutionLog): StockAlert | null {
  if (!log.success) return null
  const raw = log.response_output
  if (!raw) return null

  let data: any = null
  try { data = JSON.parse(raw) } catch { return null }

  // The log response_output may wrap the actual data in result/response structure
  if (data?.response?.result) {
    let inner = data.response.result
    if (typeof inner === 'string') {
      try { inner = JSON.parse(inner) } catch { /* skip */ }
    }
    if (inner && typeof inner === 'object') {
      if (typeof inner.text === 'string') {
        try { inner = JSON.parse(inner.text) } catch { /* skip */ }
      }
      if (typeof inner.response === 'string') {
        try { inner = JSON.parse(inner.response) } catch { /* skip */ }
      }
    }
    data = inner
  } else if (data?.result) {
    let inner = data.result
    if (typeof inner === 'string') {
      try { inner = JSON.parse(inner) } catch { /* skip */ }
    }
    data = inner
  }

  if (!data || typeof data !== 'object') return null

  return {
    id: log.id || crypto.randomUUID(),
    price: Number(data.price) || 0,
    change: Number(data.change) || 0,
    changePercent: Number(data.changePercent) || 0,
    volume: String(data.volume || '0'),
    analysis: String(data.analysis || ''),
    direction: String(data.direction || 'flat'),
    timestamp: data.timestamp ? String(data.timestamp) : log.executed_at,
  }
}

// ---------------------------------------------------------------------------
// Markdown renderer
// ---------------------------------------------------------------------------
function formatInline(text: string) {
  const parts = text.split(/\*\*(.*?)\*\*/g)
  if (parts.length === 1) return text
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-semibold">{part}</strong>
    ) : (
      part
    )
  )
}

function renderMarkdown(text: string) {
  if (!text) return null
  return (
    <div className="space-y-1">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### ')) return <h4 key={i} className="font-semibold text-sm mt-2 mb-1">{line.slice(4)}</h4>
        if (line.startsWith('## ')) return <h3 key={i} className="font-semibold text-base mt-2 mb-1">{line.slice(3)}</h3>
        if (line.startsWith('# ')) return <h2 key={i} className="font-bold text-lg mt-3 mb-1">{line.slice(2)}</h2>
        if (line.startsWith('- ') || line.startsWith('* ')) return <li key={i} className="ml-4 list-disc text-sm">{formatInline(line.slice(2))}</li>
        if (/^\d+\.\s/.test(line)) return <li key={i} className="ml-4 list-decimal text-sm">{formatInline(line.replace(/^\d+\.\s/, ''))}</li>
        if (!line.trim()) return <div key={i} className="h-1" />
        return <p key={i} className="text-sm">{formatInline(line)}</p>
      })}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function formatTimestamp(ts: string): string {
  if (!ts) return '--'
  try {
    const d = new Date(ts)
    if (isNaN(d.getTime())) return ts
    return d.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    })
  } catch {
    return ts
  }
}

function formatPrice(n: number): string {
  return n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2 })
}

function formatChange(n: number): string {
  const sign = n >= 0 ? '+' : ''
  return `${sign}${n.toFixed(2)}`
}

function formatPercent(n: number): string {
  const sign = n >= 0 ? '+' : ''
  return `${sign}${n.toFixed(2)}%`
}

// ---------------------------------------------------------------------------
// DirectionIcon
// ---------------------------------------------------------------------------
function DirectionIcon({ direction, className }: { direction: string; className?: string }) {
  const d = (direction || '').toLowerCase()
  if (d === 'up' || d === 'bullish') return <HiArrowTrendingUp className={className || 'w-5 h-5'} />
  if (d === 'down' || d === 'bearish') return <HiArrowTrendingDown className={className || 'w-5 h-5'} />
  return <HiMinus className={className || 'w-5 h-5'} />
}

function directionColor(direction: string): string {
  const d = (direction || '').toLowerCase()
  if (d === 'up' || d === 'bullish') return 'text-emerald-400'
  if (d === 'down' || d === 'bearish') return 'text-red-400'
  return 'text-muted-foreground'
}

function changeBgColor(change: number): string {
  if (change > 0) return 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
  if (change < 0) return 'bg-red-500/15 text-red-400 border-red-500/30'
  return 'bg-muted text-muted-foreground border-border'
}

// ---------------------------------------------------------------------------
// AlertCard
// ---------------------------------------------------------------------------
function AlertCard({ alert, isNew }: { alert: StockAlert; isNew?: boolean }) {
  return (
    <div className={`border border-border bg-card p-4 ${isNew ? 'animate-slide-down' : ''}`}>
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <FiClock className="w-3.5 h-3.5 text-muted-foreground" />
          <span className="text-xs text-muted-foreground">{formatTimestamp(alert.timestamp)}</span>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline" className={`text-xs font-medium ${changeBgColor(alert.change)}`}>
            <DirectionIcon direction={alert.direction} className="w-3.5 h-3.5 mr-1" />
            {formatPercent(alert.changePercent)}
          </Badge>
        </div>
      </div>

      <div className="flex items-baseline gap-3 mb-3">
        <span className="text-2xl font-bold text-foreground">{formatPrice(alert.price)}</span>
        <span className={`text-sm font-medium ${alert.change >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
          {formatChange(alert.change)}
        </span>
      </div>

      <div className="flex items-center gap-2 mb-3">
        <FiBarChart2 className="w-3.5 h-3.5 text-muted-foreground" />
        <span className="text-xs text-muted-foreground">Vol: {alert.volume}</span>
        <span className="text-xs text-muted-foreground mx-1">|</span>
        <span className={`text-xs font-medium capitalize ${directionColor(alert.direction)}`}>
          {alert.direction}
        </span>
      </div>

      {alert.analysis && (
        <div className="text-sm text-secondary-foreground leading-relaxed">
          {renderMarkdown(alert.analysis)}
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// QuickStats
// ---------------------------------------------------------------------------
function QuickStats({ alert }: { alert: StockAlert | null }) {
  if (!alert) {
    return (
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {['Price', 'Change', 'Volume', 'Updated'].map((label) => (
          <div key={label} className="border border-border bg-card p-3">
            <div className="text-xs text-muted-foreground uppercase tracking-wide mb-1">{label}</div>
            <div className="h-6 w-20 bg-muted animate-pulse" />
          </div>
        ))}
      </div>
    )
  }

  return (
    <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
      <div className="border border-border bg-card p-3">
        <div className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Price</div>
        <div className="text-xl font-bold text-foreground">{formatPrice(alert.price)}</div>
      </div>
      <div className="border border-border bg-card p-3">
        <div className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Change</div>
        <div className={`flex items-center gap-1.5 text-lg font-bold ${alert.change >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
          <DirectionIcon direction={alert.direction} className="w-4 h-4" />
          {formatChange(alert.change)} ({formatPercent(alert.changePercent)})
        </div>
      </div>
      <div className="border border-border bg-card p-3">
        <div className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Volume</div>
        <div className="text-lg font-bold text-foreground">{alert.volume}</div>
      </div>
      <div className="border border-border bg-card p-3">
        <div className="text-xs text-muted-foreground uppercase tracking-wide mb-1">Updated</div>
        <div className="text-sm font-medium text-foreground">{formatTimestamp(alert.timestamp)}</div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main Page
// ---------------------------------------------------------------------------
export default function Page() {
  const [alerts, setAlerts] = useState<StockAlert[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [schedule, setSchedule] = useState<Schedule | null>(null)
  const [scheduleLoading, setScheduleLoading] = useState(false)
  const [scheduleError, setScheduleError] = useState<string | null>(null)
  const [isActive, setIsActive] = useState(true)
  const [toggling, setToggling] = useState(false)
  const [logs, setLogs] = useState<ExecutionLog[]>([])
  const [logsLoading, setLogsLoading] = useState(false)
  const [showSample, setShowSample] = useState(false)
  const [newAlertId, setNewAlertId] = useState<string | null>(null)
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null)
  const [mounted, setMounted] = useState(false)
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const latestAlert = alerts.length > 0 ? alerts[0] : null
  const displayAlerts = showSample ? SAMPLE_ALERTS : alerts

  // Fetch schedule on mount
  const fetchScheduleStatus = useCallback(async () => {
    setScheduleLoading(true)
    setScheduleError(null)
    try {
      const res = await getSchedule(SCHEDULE_ID)
      if (res.success && res.schedule) {
        setSchedule(res.schedule)
        setIsActive(res.schedule.is_active)
      } else {
        setScheduleError(res.error || 'Could not fetch schedule')
      }
    } catch {
      setScheduleError('Network error fetching schedule')
    }
    setScheduleLoading(false)
  }, [])

  // Fetch execution logs
  const fetchLogs = useCallback(async () => {
    setLogsLoading(true)
    try {
      const res = await getScheduleLogs(SCHEDULE_ID, { limit: 50 })
      if (res.success && Array.isArray(res.executions)) {
        setLogs(res.executions)
        // Parse logs into alerts
        const parsed: StockAlert[] = []
        for (const log of res.executions) {
          const alert = parseLogResponse(log)
          if (alert) {
            parsed.push(alert)
          }
        }
        if (parsed.length > 0) {
          setAlerts(prev => {
            const existingIds = new Set(prev.map(a => a.id))
            const newAlerts = parsed.filter(a => !existingIds.has(a.id))
            if (newAlerts.length === 0) return prev
            const merged = [...prev, ...newAlerts]
            merged.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
            return merged
          })
        }
      }
    } catch {
      // Silently fail on log fetch
    }
    setLogsLoading(false)
  }, [])

  useEffect(() => {
    setMounted(true)
    fetchScheduleStatus()
    fetchLogs()

    // Poll every 60 seconds for new logs and schedule status
    pollRef.current = setInterval(() => {
      fetchScheduleStatus()
      fetchLogs()
    }, 60000)

    return () => {
      if (pollRef.current) clearInterval(pollRef.current)
    }
  }, [fetchScheduleStatus, fetchLogs])

  // Clear new alert highlight after animation
  useEffect(() => {
    if (newAlertId) {
      const timer = setTimeout(() => setNewAlertId(null), 500)
      return () => clearTimeout(timer)
    }
  }, [newAlertId])

  // Analyze Now handler
  const handleAnalyzeNow = async () => {
    setLoading(true)
    setError(null)
    setActiveAgentId(AGENT_ID)
    try {
      const result = await callAIAgent(
        'Analyze the current Microsoft (MSFT) stock price, volume, and recent movements. Provide a concise 2-3 sentence alert with current price, change percentage, volume assessment, and any notable catalysts.',
        AGENT_ID
      )
      const alert = parseAgentResponse(result)
      if (alert) {
        setNewAlertId(alert.id)
        setAlerts(prev => [alert, ...prev])
      } else {
        setError('Could not parse agent response. The agent may have returned an unexpected format.')
      }
    } catch {
      setError('Failed to reach the agent. Please try again.')
    }
    setLoading(false)
    setActiveAgentId(null)
  }

  // Pause / Resume handler
  const handleToggle = async () => {
    setToggling(true)
    try {
      if (isActive) {
        const res = await pauseSchedule(SCHEDULE_ID)
        if (res.success) {
          setIsActive(false)
        }
      } else {
        const res = await resumeSchedule(SCHEDULE_ID)
        if (res.success) {
          setIsActive(true)
        }
      }
    } catch {
      // silently handle
    }
    setToggling(false)
  }

  if (!mounted) return null

  return (
    <div className="min-h-screen bg-background text-foreground">
      {/* Header */}
      <header className="border-b border-border bg-card">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <FiActivity className="w-5 h-5 text-primary" />
            <h1 className="text-lg font-semibold text-foreground tracking-tight">MSFT Stock Monitor</h1>
            <Badge variant="outline" className="text-xs font-mono bg-secondary text-secondary-foreground border-border">MSFT</Badge>
            {isActive ? (
              <Badge className="text-xs bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/15">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse-live mr-1.5 inline-block" />
                LIVE
              </Badge>
            ) : (
              <Badge variant="outline" className="text-xs text-muted-foreground border-border">
                <IoMdPause className="w-3 h-3 mr-1" />
                PAUSED
              </Badge>
            )}
          </div>

          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2">
              <span className="text-xs text-muted-foreground">Sample Data</span>
              <Switch checked={showSample} onCheckedChange={setShowSample} />
            </div>
            <Separator orientation="vertical" className="h-6" />
            <Button
              size="sm"
              onClick={handleAnalyzeNow}
              disabled={loading}
              className="bg-primary text-primary-foreground hover:bg-primary/90 text-xs font-medium"
            >
              {loading ? (
                <FiRefreshCw className="w-3.5 h-3.5 mr-1.5 animate-spin" />
              ) : (
                <FiActivity className="w-3.5 h-3.5 mr-1.5" />
              )}
              {loading ? 'Analyzing...' : 'Analyze Now'}
            </Button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-4 py-4 space-y-4">
        {/* Error Banner */}
        {error && (
          <div className="border border-red-500/30 bg-red-500/10 text-red-400 text-sm p-3 flex items-center justify-between">
            <span>{error}</span>
            <button onClick={() => setError(null)} className="text-red-400 hover:text-red-300 text-xs underline">Dismiss</button>
          </div>
        )}

        {/* Quick Stats */}
        <QuickStats alert={showSample ? SAMPLE_ALERTS[0] : latestAlert} />

        {/* Tabs: Alert Feed / Schedule */}
        <Tabs defaultValue="feed" className="w-full">
          <TabsList className="bg-secondary border border-border">
            <TabsTrigger value="feed" className="text-xs data-[state=active]:bg-card data-[state=active]:text-foreground">Alert Feed</TabsTrigger>
            <TabsTrigger value="schedule" className="text-xs data-[state=active]:bg-card data-[state=active]:text-foreground">Schedule</TabsTrigger>
            <TabsTrigger value="agents" className="text-xs data-[state=active]:bg-card data-[state=active]:text-foreground">Agents</TabsTrigger>
          </TabsList>

          {/* ALERT FEED TAB */}
          <TabsContent value="feed" className="mt-3">
            {displayAlerts.length === 0 ? (
              <Card className="border-border bg-card">
                <CardContent className="flex flex-col items-center justify-center py-16 text-center">
                  <FiActivity className="w-10 h-10 text-muted-foreground mb-4" />
                  <p className="text-sm text-muted-foreground max-w-md">
                    Monitoring will begin shortly -- your first MSFT alert will appear here in under 10 minutes.
                  </p>
                  <p className="text-xs text-muted-foreground mt-2">
                    Or click &quot;Analyze Now&quot; to get an immediate update.
                  </p>
                  <div className="flex items-center gap-2 mt-6">
                    <div className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                    <span className="text-xs text-muted-foreground">Waiting for data</span>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <ScrollArea className="h-[520px]">
                <div className="space-y-2 pr-3">
                  {displayAlerts.map((alert) => (
                    <AlertCard key={alert.id} alert={alert} isNew={alert.id === newAlertId} />
                  ))}
                </div>
              </ScrollArea>
            )}
          </TabsContent>

          {/* SCHEDULE TAB */}
          <TabsContent value="schedule" className="mt-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {/* Schedule Status Card */}
              <Card className="border-border bg-card">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-2">
                    <FiClock className="w-4 h-4 text-primary" />
                    Schedule Status
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {scheduleLoading && !schedule ? (
                    <div className="space-y-2">
                      <div className="h-4 w-32 bg-muted animate-pulse" />
                      <div className="h-4 w-48 bg-muted animate-pulse" />
                    </div>
                  ) : scheduleError ? (
                    <p className="text-sm text-red-400">{scheduleError}</p>
                  ) : (
                    <>
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">Status</span>
                        {isActive ? (
                          <Badge className="text-xs bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 hover:bg-emerald-500/15">Active</Badge>
                        ) : (
                          <Badge variant="outline" className="text-xs text-muted-foreground">Paused</Badge>
                        )}
                      </div>
                      <Separator />
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">Frequency</span>
                        <span className="text-xs text-foreground font-medium">
                          {schedule?.cron_expression ? cronToHuman(schedule.cron_expression) : 'Every 10 minutes'}
                        </span>
                      </div>
                      <Separator />
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">Timezone</span>
                        <span className="text-xs text-foreground font-medium">
                          {schedule?.timezone || 'America/New_York'}
                        </span>
                      </div>
                      <Separator />
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">Next Run</span>
                        <span className="text-xs text-foreground font-medium">
                          {schedule?.next_run_time ? formatTimestamp(schedule.next_run_time) : '--'}
                        </span>
                      </div>
                      <Separator />
                      <div className="flex items-center justify-between">
                        <span className="text-xs text-muted-foreground">Last Run</span>
                        <span className="text-xs text-foreground font-medium">
                          {schedule?.last_run_at ? formatTimestamp(schedule.last_run_at) : '--'}
                        </span>
                      </div>
                      <Separator />
                      <div className="pt-2">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={handleToggle}
                          disabled={toggling}
                          className="w-full text-xs"
                        >
                          {toggling ? (
                            <FiRefreshCw className="w-3.5 h-3.5 mr-1.5 animate-spin" />
                          ) : isActive ? (
                            <IoMdPause className="w-3.5 h-3.5 mr-1.5" />
                          ) : (
                            <IoMdPlay className="w-3.5 h-3.5 mr-1.5" />
                          )}
                          {toggling ? 'Updating...' : isActive ? 'Pause Schedule' : 'Resume Schedule'}
                        </Button>
                      </div>
                    </>
                  )}
                </CardContent>
              </Card>

              {/* Execution History Card */}
              <Card className="border-border bg-card">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm font-medium flex items-center gap-2">
                    <FiBarChart2 className="w-4 h-4 text-primary" />
                    Execution History
                    {logsLoading && <FiRefreshCw className="w-3 h-3 animate-spin text-muted-foreground" />}
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  {Array.isArray(logs) && logs.length > 0 ? (
                    <ScrollArea className="h-[280px]">
                      <div className="space-y-1.5 pr-2">
                        {logs.slice(0, 20).map((log) => (
                          <div key={log.id} className="flex items-center justify-between py-1.5 border-b border-border last:border-b-0">
                            <div className="flex items-center gap-2">
                              <div className={`w-1.5 h-1.5 rounded-full ${log.success ? 'bg-emerald-400' : 'bg-red-400'}`} />
                              <span className="text-xs text-muted-foreground">{formatTimestamp(log.executed_at)}</span>
                            </div>
                            <Badge variant="outline" className={`text-[10px] ${log.success ? 'text-emerald-400 border-emerald-500/30' : 'text-red-400 border-red-500/30'}`}>
                              {log.success ? 'OK' : 'FAIL'}
                            </Badge>
                          </div>
                        ))}
                      </div>
                    </ScrollArea>
                  ) : (
                    <div className="flex flex-col items-center justify-center py-8 text-center">
                      <FiClock className="w-6 h-6 text-muted-foreground mb-2" />
                      <p className="text-xs text-muted-foreground">No execution history yet.</p>
                    </div>
                  )}
                </CardContent>
              </Card>
            </div>
          </TabsContent>

          {/* AGENTS TAB */}
          <TabsContent value="agents" className="mt-3">
            <Card className="border-border bg-card">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm font-medium">Agent Information</CardTitle>
              </CardHeader>
              <CardContent>
                <div className="border border-border bg-secondary/50 p-3">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      <FiActivity className="w-4 h-4 text-primary" />
                      <span className="text-sm font-medium text-foreground">MSFT Stock Alert Agent</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {activeAgentId === AGENT_ID ? (
                        <Badge className="text-[10px] bg-primary/20 text-primary border border-primary/30 hover:bg-primary/20">
                          <FiRefreshCw className="w-2.5 h-2.5 mr-1 animate-spin" />
                          RUNNING
                        </Badge>
                      ) : (
                        <Badge variant="outline" className="text-[10px] text-muted-foreground border-border">IDLE</Badge>
                      )}
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Agent ID</span>
                      <span className="text-xs text-foreground font-mono">{AGENT_ID}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Type</span>
                      <span className="text-xs text-foreground">JSON (Structured Response)</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Purpose</span>
                      <span className="text-xs text-foreground">Monitors MSFT stock price, volume, and movements</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-xs text-muted-foreground">Schedule</span>
                      <span className="text-xs text-foreground">Every 10 minutes (America/New_York)</span>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      </main>
    </div>
  )
}
