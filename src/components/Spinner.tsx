import { motion } from 'framer-motion'
import React from 'react'

export default function Spinner() {
  return (
    <motion.div
      className="h-[44px] w-[44px] rounded-full border-2 border-gray-200/50 border-t-blue-600"
      animate={{ rotate: 360 }}
      transition={{ duration: 0.9, repeat: Infinity, ease: 'linear' }}
    />
  )
}

