import { wireNotes } from '../layers/md/server/utils/notes'

// The md layer's Nitro plugin, once per test process (bun runs every test file in one). Import after `useTestDb()`.
wireNotes()
