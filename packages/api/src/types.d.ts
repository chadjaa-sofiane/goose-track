export {}
declare global {
    namespace Express {
        interface User {
            _id: string
            email: string
            name: string
            avatarKey?: string | null
            avatarURL?: string | null
            createdAt: string
            updatedAt: string
            __v: string
        }
    }
}
