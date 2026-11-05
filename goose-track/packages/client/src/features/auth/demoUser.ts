export const DEMO_USER = {
    email: 'demo@orbitflow.app',
    password: import.meta.env.VITE_DEMO_USER_PASSWORD as string | undefined,
} as const
