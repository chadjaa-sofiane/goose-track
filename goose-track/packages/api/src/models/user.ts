import { Schema, model } from 'mongoose'

const userSchema = new Schema(
    {
        name: {
            type: String,
            required: true,
            unique: true,
        },
        email: {
            type: String,
            required: true,
            unique: true,
        },
        password: {
            type: String,
            required: true,
        },
        phone: {
            type: String,
        },
        birthday: {
            type: Date,
        },
        skype: {
            type: String,
        },
        // Profile picture stored in the S3 bucket: object key + public URL.
        avatarKey: {
            type: String,
        },
        avatarURL: {
            type: String,
        },
    },
    {
        timestamps: true,
    }
)

export default model('User', userSchema)
