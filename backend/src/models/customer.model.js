import mongoose from 'mongoose';


const customerSchema = new mongoose.Schema({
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
    phone: { 
        type: String, 
        default: '' 
    },
    currentBalance: { 
        type: Number, 
        default: 0  // customer ke upar udhar 
    }, 
  },
  { timestamps: true }
);

export const Customer = mongoose.model('Customer', customerSchema);