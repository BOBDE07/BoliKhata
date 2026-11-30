import mongoose from "mongoose";


const itemShema = new mongoose.Schema({
    name: { 
        type: String, 
        required: true, 
        trim: true 
    },
    aliases: [{ 
        type: String, 
        lowercase: true, 
        trim: true 
    }],
    unit: { 
        type: String, 
        required: true, 
        default: 'pcs' // kg, litre, packet, pcs
    }, 
    price: { 
        type: Number, 
        required: true, 
        min: 0 
    },
    stockQty: { 
        type: Number, 
        required: true, 
        default: 0, 
        min: 0 
    }
  
} , { timestamps : true }) 

export const Item = mongoose.model('Item', itemShema ) ; 