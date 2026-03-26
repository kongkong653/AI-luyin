import { AnimatePresence, motion } from 'framer-motion'
import React from 'react'

export default function PulseRings({ active }: { active: boolean }) {
  return (
    <AnimatePresence>
      {active && (
        <>
          <motion.div
            key="ring1"
            className="pointer-events-none absolute inset-0 rounded-full border border-blue-400/30"
            animate={{ scale: [1, 1.5], opacity: [0.5, 0] }}
            initial={{ scale: 1, opacity: 0.5 }}
            transition={{ duration: 1.2, repeat: Infinity, ease: 'easeOut' }}
          />
          <motion.div
            key="ring2"
            className="pointer-events-none absolute inset-0 rounded-full border border-blue-400/20"
            animate={{ scale: [1, 1.5], opacity: [0.35, 0] }}
            initial={{ scale: 1, opacity: 0.35 }}
            transition={{ duration: 1.2, repeat: Infinity, ease: 'easeOut', delay: 0.15 }}
          />
        </>
      )}
    </AnimatePresence>
  )
}

