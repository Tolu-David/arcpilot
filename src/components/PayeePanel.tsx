import { useEffect, useState } from 'react'
import {
  useAccount,
  useReadContract,
  useWriteContract,
  useWaitForTransactionReceipt,
  useSwitchChain,
} from 'wagmi'
import { isAddress } from 'viem'
import { motion, AnimatePresence } from 'framer-motion'
import { UserCheck, AlertCircle, CheckCircle2, ExternalLink, ChevronDown, ChevronUp } from 'lucide-react'
import { toast } from 'sonner'
import { ARCPILOT_ABI } from '@/lib/abi'
import { formatUSDC, getExplorerTxUrl } from '@/lib/utils'
import { validatePayeeInput, MAX_LABEL_LENGTH } from '@/lib/payee'
import { ARC_CHAIN_ID } from '@/config'
import { ARC_NETWORK } from '@/lib/network'

interface PayeePanelProps {
  contractAddress: `0x${string}`
}

function short(addr: string): string {
  return `${addr.slice(0, 6)}…${addr.slice(-4)}`
}

/**
 * Owner-only panel that allowlists a payee (calls setPayee).
 * The wallet must be the contract owner, which is read from the contract.
 * Nothing is sent unless the form validates; the contract enforces the rest.
 */
export function PayeePanel({ contractAddress }: PayeePanelProps) {
  const { address, chainId, isConnected } = useAccount()
  const { switchChain } = useSwitchChain()
  const [open, setOpen] = useState(true)
  const [payeeAddr, setPayeeAddr] = useState('')
  const [label, setLabel] = useState('')
  const [dailyLimit, setDailyLimit] = useState('')
  const [noLimit, setNoLimit] = useState(false)

  const wrongChain = chainId !== ARC_CHAIN_ID

  const { data: owner } = useReadContract({
    address: contractAddress,
    abi: ARCPILOT_ABI,
    functionName: 'owner',
    chainId: ARC_CHAIN_ID,
  })
  const ownerAddr = typeof owner === 'string' ? owner : undefined
  const isOwner =
    !!address && !!ownerAddr && address.toLowerCase() === ownerAddr.toLowerCase()

  const trimmed = payeeAddr.trim()
  const lookupAddr = isAddress(trimmed) ? (trimmed as `0x${string}`) : undefined

  const { data: existing, refetch } = useReadContract({
    address: contractAddress,
    abi: ARCPILOT_ABI,
    functionName: 'payees',
    args: lookupAddr ? [lookupAddr] : undefined,
    chainId: ARC_CHAIN_ID,
    query: { enabled: !!lookupAddr },
  })

  const { writeContract, data: hash, isPending, error: writeError, reset } = useWriteContract()
  const { isLoading: confirming, isSuccess } = useWaitForTransactionReceipt({ hash })

  useEffect(() => {
    if (isSuccess) {
      toast.success('Payee saved onchain.')
      refetch()
    }
  }, [isSuccess, refetch])

  const validation = validatePayeeInput({ address: payeeAddr, label, dailyLimit, noLimit })
  const showValidation = !validation.ok && (payeeAddr !== '' || label !== '' || dailyLimit !== '')

  const busy = isPending || confirming
  const canSubmit = isConnected && !wrongChain && isOwner && validation.ok && !busy

  function submit() {
    if (!canSubmit || !validation.ok) return
    writeContract({
      address: contractAddress,
      abi: ARCPILOT_ABI,
      functionName: 'setPayee',
      args: [validation.payee, validation.label, validation.dailyLimit],
      chainId: ARC_CHAIN_ID,
    })
  }

  function again() {
    reset()
    setPayeeAddr('')
    setLabel('')
    setDailyLimit('')
    setNoLimit(false)
  }

  // existing = [label, dailyLimit, spentToday, dayStart, allowed]
  const existingTuple = Array.isArray(existing) ? existing : undefined
  const existingAllowed = existingTuple ? Boolean(existingTuple[4]) : undefined

  return (
    <div data-testid="payee-panel" className="rounded-2xl border border-white/10 bg-white/5">
      <button
        data-testid="payee-toggle"
        className="w-full flex items-center justify-between px-6 py-4 text-left"
        onClick={() => setOpen((o) => !o)}
      >
        <div className="flex items-center gap-2">
          <UserCheck size={14} className="text-arc-accent-light" />
          <span className="font-display font-semibold text-white text-sm">Allowlist a payee</span>
        </div>
        {open ? (
          <ChevronUp size={16} className="text-arc-muted" />
        ) : (
          <ChevronDown size={16} className="text-arc-muted" />
        )}
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            key="payee-body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="overflow-hidden"
          >
            <div className="border-t border-white/10 px-6 py-4 space-y-4">
              {isSuccess && hash ? (
                <div className="flex flex-col items-center gap-3 py-4" data-testid="payee-success">
                  <CheckCircle2 size={32} className="text-emerald-400" />
                  <p className="text-white font-semibold">Payee saved</p>
                  <a
                    href={getExplorerTxUrl(hash)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center gap-1 text-xs text-arc-accent-light hover:underline"
                  >
                    <ExternalLink size={12} />
                    View on explorer
                  </a>
                  <button onClick={again} className="text-xs text-arc-muted hover:text-white transition-colors">
                    Add another payee
                  </button>
                </div>
              ) : (
                <>
                  <p className="text-xs text-arc-muted">
                    The contract only pays wallets on this list. Only the contract owner can change it.
                  </p>

                  {isConnected && ownerAddr && !isOwner && (
                    <div
                      data-testid="payee-not-owner"
                      className="flex items-start gap-2 rounded-lg bg-amber-400/10 border border-amber-400/20 px-3 py-2 text-amber-400 text-xs"
                    >
                      <AlertCircle size={13} className="mt-0.5 shrink-0" />
                      <span>
                        Your connected wallet is not the contract owner. Connect {short(ownerAddr)} to make changes.
                      </span>
                    </div>
                  )}

                  {wrongChain && isConnected && (
                    <div
                      data-testid="payee-wrong-chain"
                      className="flex items-center justify-between rounded-lg bg-amber-400/10 border border-amber-400/20 px-3 py-2"
                    >
                      <div className="flex items-center gap-2 text-amber-400 text-xs">
                        <AlertCircle size={13} />
                        Switch to {ARC_NETWORK.name}
                      </div>
                      <button
                        onClick={() => switchChain({ chainId: ARC_CHAIN_ID })}
                        className="text-xs text-amber-300 font-medium hover:underline"
                      >
                        Switch
                      </button>
                    </div>
                  )}

                  <div>
                    <label className="text-[11px] text-arc-muted uppercase tracking-caps block mb-1.5">
                      Payee wallet address
                    </label>
                    <input
                      data-testid="payee-address-input"
                      value={payeeAddr}
                      onChange={(e) => setPayeeAddr(e.target.value)}
                      placeholder="0x…"
                      spellCheck={false}
                      className="w-full bg-white/10 rounded-lg px-3 py-2.5 text-sm font-mono text-white placeholder:text-arc-muted border border-white/10 focus:outline-none focus:border-arc-accent"
                    />
                    {lookupAddr && existingTuple && (
                      <p data-testid="payee-existing" className="text-xs mt-1.5 text-arc-muted">
                        {existingAllowed
                          ? `Already allowlisted as "${String(existingTuple[0])}" with a daily limit of ${
                              (existingTuple[1] as bigint) === 0n
                                ? 'none'
                                : `$${formatUSDC(existingTuple[1] as bigint)}`
                            }. Saving updates it and keeps today's spending.`
                          : 'Not on the allowlist yet.'}
                      </p>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] text-arc-muted uppercase tracking-caps block mb-1.5">Label</label>
                      <input
                        data-testid="payee-label-input"
                        value={label}
                        onChange={(e) => setLabel(e.target.value)}
                        maxLength={MAX_LABEL_LENGTH + 8}
                        placeholder="Data Scraper"
                        className="w-full bg-white/10 rounded-lg px-3 py-2.5 text-sm text-white placeholder:text-arc-muted border border-white/10 focus:outline-none focus:border-arc-accent"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] text-arc-muted uppercase tracking-caps block mb-1.5">
                        Daily limit (USDC)
                      </label>
                      <input
                        data-testid="payee-limit-input"
                        value={dailyLimit}
                        onChange={(e) => setDailyLimit(e.target.value)}
                        disabled={noLimit}
                        placeholder="10"
                        inputMode="decimal"
                        className="w-full bg-white/10 rounded-lg px-3 py-2.5 text-sm text-white tabular-nums placeholder:text-arc-muted border border-white/10 focus:outline-none focus:border-arc-accent disabled:opacity-40"
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs text-arc-muted cursor-pointer">
                    <input
                      data-testid="payee-nolimit"
                      type="checkbox"
                      checked={noLimit}
                      onChange={(e) => setNoLimit(e.target.checked)}
                    />
                    No daily limit for this payee (the treasury-wide limit still applies)
                  </label>

                  {showValidation && !validation.ok && (
                    <p data-testid="payee-validation-error" className="text-xs text-red-400">
                      {validation.error}
                    </p>
                  )}

                  {writeError && (
                    <p data-testid="payee-write-error" className="text-xs text-red-400">
                      The wallet or network rejected the transaction. Nothing was changed.
                    </p>
                  )}

                  <button
                    data-testid="payee-submit"
                    onClick={submit}
                    disabled={!canSubmit}
                    className="w-full py-3 bg-arc-accent text-white font-semibold rounded-xl hover:bg-arc-accent-light disabled:opacity-40 transition-colors text-sm"
                  >
                    {isPending ? 'Confirm in wallet…' : confirming ? 'Confirming…' : 'Allowlist payee'}
                  </button>

                  {!isConnected && (
                    <p className="text-[11px] text-arc-muted text-center">Connect the owner wallet to continue.</p>
                  )}
                </>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
