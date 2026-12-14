const mongoose = require('mongoose');

const messageSchema = new mongoose.Schema(
  {
    sender: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    senderName: { type: String, required: true },
    senderRole: { type: String, required: true },
    text: { type: String, required: true },
  },
  { timestamps: true }
);

const dayAdjustmentSchema = new mongoose.Schema(
  {
    date: { type: String, required: true }, // e.g., "12 Dec 2026"
    workedHours: { type: Number, default: 0 },
    requiredHours: { type: Number, default: 8.5 },
    adjustmentType: {
      type: String,
      enum: ['Full Day Credit', 'Extra Hours Offset', 'Founder Waiver', 'LWP Deduction'],
      default: 'Full Day Credit',
    },
    amountAdjustment: { type: Number, default: 0 }, // + or - in INR
    reason: { type: String, default: '' }, // Employee "why to adjust" note
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected'],
      default: 'Pending',
    },
    adminNote: { type: String, default: '' },
    messages: [messageSchema],
  },
  { _id: true, timestamps: true }
);

const payrollSchema = new mongoose.Schema(
  {
    employee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    employeeId: {
      type: String,
      required: true,
    },
    month: {
      type: String, // e.g., "Dec"
      required: true,
    },
    year: {
      type: Number, // e.g., 2026
      required: true,
    },
    baseSalary: {
      type: Number,
      default: 25000,
    },
    incentives: {
      type: Number,
      default: 0,
    },
    incentiveNote: {
      type: String,
      default: '',
    },
    totalWorkingDays: {
      type: Number,
      default: 26,
    },
    presentDays: {
      type: Number, // >= 8.5 hours (8h+ count)
      default: 0,
    },
    normalShiftDays: {
      type: Number, // 8.0 to 8.49 hours (e.g., 8h 10m)
      default: 0,
    },
    underEightHourDays: {
      type: Number, // < 8.0 hours (Red)
      default: 0,
    },
    approvedPaidLeaves: {
      type: Number,
      default: 0,
    },
    lwpDays: {
      type: Number,
      default: 0,
    },
    lwpDeduction: {
      type: Number,
      default: 0,
    },
    netAdjustments: {
      type: Number,
      default: 0,
    },
    netPayable: {
      type: Number,
      default: 0,
    },
    status: {
      type: String,
      enum: ['Draft', 'Pending Review', 'Approved', 'Paid'],
      default: 'Draft',
    },
    dayAdjustments: [dayAdjustmentSchema],
    threadMessages: [messageSchema],
  },
  { timestamps: true }
);

payrollSchema.index({ employee: 1, month: 1, year: 1 }, { unique: true });

module.exports = mongoose.model('Payroll', payrollSchema);