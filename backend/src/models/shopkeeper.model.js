import mongoose from "mongoose";

const shopkeeperSchema = new mongoose.Schema({
    name: { 
        type: String, 
        required: true, 
        trim: true 
    },
    shopName: { 
        type: String, 
        required: true, 
        trim: true 
    },
    language: { 
        type: String, 
        default: 'hinglish' 
    }
} , { timestamps : true }) 

export const Shopkeeper = mongoose.model('Shopkeeper', shopkeeperSchema ) ; 