import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap shrink-0 rounded-md text-sm font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1E3A8A] dark:focus-visible:outline-[#3B82F6] disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default:
          'bg-[#1E3A8A] text-white hover:bg-[#172E6E] dark:bg-[#2563EB] dark:hover:bg-[#1D4ED8]',
        secondary:
          'bg-[#F2F0EB] text-[#1C1917] hover:bg-[#E7E4DC] dark:bg-[#222220] dark:text-[#F5F5F4] dark:hover:bg-[#2E2D2A]',
        outline:
          'border border-[#E4E0D8] bg-white text-[#1C1917] hover:bg-[#F2F0EB] dark:border-[#2E2D2A] dark:bg-[#181817] dark:text-[#F5F5F4] dark:hover:bg-[#222220]',
        ghost:
          'text-[#44403C] hover:bg-[#F2F0EB] hover:text-[#1C1917] dark:text-[#D6D3D1] dark:hover:bg-[#222220] dark:hover:text-[#F5F5F4]',
        destructive:
          'bg-[#B91C1C] text-white hover:bg-[#991B1B] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C]',
        link: 'text-[#1E3A8A] underline-offset-4 hover:underline dark:text-[#60A5FA]',
      },
      size: {
        default: 'h-10 px-4 py-2',
        sm: 'h-9 px-3 text-xs',
        lg: 'h-11 px-6 text-sm',
        icon: 'h-10 w-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = 'Button';
