// =============================================================================
// ViewToggle - iOS風のSegmented Controlコンポーネント
// =============================================================================

import { useId } from 'react';
import { motion } from 'framer-motion';
import { cn } from '../../lib/utils';

interface ViewToggleOption {
    label: string;
    value: string;
    icon?: React.ReactNode;
}

interface ViewToggleProps {
    options: ViewToggleOption[];
    value: string;
    onChange: (value: string) => void;
    className?: string;
}

export function ViewToggle({ options, value, onChange, className }: ViewToggleProps) {
    const layoutId = useId();

    return (
        <div
            className={cn(
                'relative flex items-center gap-1 p-1 bg-surface/90 rounded-2xl border border-white/[0.06] shadow-inner',
                className
            )}
        >
            {options.map((option) => {
                const isActive = option.value === value;

                return (
                    <button
                        key={option.value}
                        type="button"
                        onClick={() => onChange(option.value)}
                        className={cn(
                            'relative z-10 flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs sm:text-sm font-medium transition-colors',
                            isActive ? 'text-white' : 'text-gray-400 hover:text-gray-200'
                        )}
                    >
                        {isActive && (
                            <motion.div
                                layoutId={`view-toggle-pill-${layoutId}`}
                                className="absolute inset-0 bg-gradient-to-b from-white/[0.13] to-white/[0.06] rounded-xl ring-1 ring-white/[0.12] shadow-sm -z-10"
                                transition={{
                                    type: 'spring',
                                    stiffness: 480,
                                    damping: 36,
                                }}
                            />
                        )}
                        <span className={cn('transition-colors', isActive ? 'text-primary-400' : 'text-gray-500')}>
                            {option.icon}
                        </span>
                        <span>{option.label}</span>
                    </button>
                );
            })}
        </div>
    );
}

export default ViewToggle;
