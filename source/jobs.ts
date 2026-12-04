import type {StorageConfig} from "./types.ts"

export interface StorageJobDefinition {
  name: string
  queue: string
  description: string
  deduplicationKey: string
  retry: {attempts: number; backoffMs: number}
  dlq: boolean
  timeoutMs: number
  schedule: string | null
}

/**
 * Job descriptors consumed by the host Raiton queue. The module never
 * implements a queue: it declares names, deduplication keys, retries and DLQ
 * semantics, and the host applies its own outbox and retry policy.
 */
export const STORAGE_JOBS: readonly StorageJobDefinition[] = [
  {
    name: "storage.scan",
    queue: "storage",
    description: "Scanne les objets en attente et applique la quarantaine.",
    deduplicationKey: "storage:scan:{tenantId}:{objectId}",
    retry: {attempts: 5, backoffMs: 30_000},
    dlq: true,
    timeoutMs: 300_000,
    schedule: null,
  },
  {
    name: "storage.variants",
    queue: "storage",
    description: "Génère les variantes d'images planifiées.",
    deduplicationKey: "storage:variants:{tenantId}:{objectId}:{profile}",
    retry: {attempts: 3, backoffMs: 60_000},
    dlq: true,
    timeoutMs: 300_000,
    schedule: null,
  },
  {
    name: "storage.lifecycle",
    queue: "storage",
    description: "Applique les règles de rétention, archivage, transition et suppression.",
    deduplicationKey: "storage:lifecycle:{tenantId}:{bucket}:{period}",
    retry: {attempts: 5, backoffMs: 60_000},
    dlq: true,
    timeoutMs: 600_000,
    schedule: "0 3 * * *",
  },
  {
    name: "storage.multipart.cleanup",
    queue: "storage",
    description: "Expire et nettoie les uploads multipart orphelins.",
    deduplicationKey: "storage:multipart:cleanup:{tenantId}:{date}",
    retry: {attempts: 3, backoffMs: 30_000},
    dlq: true,
    timeoutMs: 120_000,
    schedule: "0 */6 * * *",
  },
  {
    name: "storage.quota.reconcile",
    queue: "storage",
    description: "Recalcule l'usage des quotas et signale les dépassements.",
    deduplicationKey: "storage:quota:reconcile:{tenantId}:{period}",
    retry: {attempts: 3, backoffMs: 60_000},
    dlq: true,
    timeoutMs: 300_000,
    schedule: "0 1 * * *",
  },
]

export interface StorageJobPlan {
  jobs: StorageJobDefinition[]
  queues: string[]
  outbox: boolean
}

export function planStorageJobs(config: StorageConfig): StorageJobPlan {
  const enabled = new Set(config.capabilities)
  const jobs = STORAGE_JOBS.filter(job => {
    if (job.name === "storage.scan") return enabled.has("antivirus")
    if (job.name === "storage.variants") return enabled.has("images")
    if (job.name === "storage.lifecycle") return enabled.has("lifecycle")
    if (job.name === "storage.multipart.cleanup") return enabled.has("multipart")
    if (job.name === "storage.quota.reconcile") return enabled.has("quotas")
    return enabled.has("foundation")
  })
  return {
    jobs: jobs.map(job => ({...job, retry: {...job.retry}})),
    queues: [...new Set(jobs.map(job => job.queue))],
    outbox: enabled.has("antivirus") || enabled.has("lifecycle"),
  }
}
