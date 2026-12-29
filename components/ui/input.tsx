import * as React from 'react';
import { cn } from '@/lib/utils';

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>;

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          'flex h-10 w-full rounded-md border border-[#E4E0D8] bg-white px-3 py-2 text-sm text-[#1C1917] placeholder:text-[#78716C] focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[#1E3A8A] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#2E2D2A] dark:bg-[#181817] dark:text-[#F5F5F4] dark:placeholder:text-[#78716C] dark:focus-visible:outline-[#3B82F6]',
          className
        )}
        ref={ref}
        {...props}
      />
    );
  }
);
Input.displayName = 'Input';
