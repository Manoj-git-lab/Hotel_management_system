export type UserRole = 'admin' | 'manager' | 'guest' | 'housekeeping';
export type HotelStatus = 'pending' | 'active' | 'suspended';
export type RoomStatus = 'available' | 'occupied' | 'dirty' | 'cleaning' | 'maintenance';
export type BookingStatus = 'pending' | 'confirmed' | 'checked_in' | 'checked_out' | 'cancelled';
export type TaskType = 'checkout_clean' | 'daily_service' | 'deep_clean' | 'maintenance_check';
export type TaskPriority = 'low' | 'medium' | 'high' | 'urgent';
export type TaskStatus = 'pending' | 'in_progress' | 'completed';

export interface User {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  role: UserRole;
  hotel_id: number | null;
  hotel_name?: string | null;
  hotel_city?: string | null;
  is_active: boolean;
  created_at?: string;
}

export interface Hotel {
  id: number;
  name: string;
  city: string;
  address: string;
  description: string;
  star_rating: number;
  phone: string;
  email: string;
  image_url: string;
  status: HotelStatus;
  starting_price?: number | null;
  available_rooms?: number;
  total_rooms?: number;
  managers?: string | null;
}

export interface RoomType {
  id: number;
  hotel_id: number;
  hotel_name?: string;
  hotel_city?: string;
  name: string;
  description: string;
  base_price: number;
  capacity: number;
  bed_type: string;
  amenities: string;
  image_url: string;
  room_count?: number;
  available_rooms?: number;
}

export interface Room {
  id: number;
  hotel_id: number;
  room_type_id: number;
  room_type_name?: string;
  base_price?: number;
  capacity?: number;
  room_number: string;
  floor: number;
  status: RoomStatus;
  current_guest?: string | null;
}

export interface Booking {
  id: number;
  booking_code: string;
  guest_id: number;
  guest_name?: string;
  guest_email?: string;
  guest_phone?: string;
  hotel_id: number;
  hotel_name?: string;
  hotel_city?: string;
  hotel_image?: string;
  room_type_id: number;
  room_type_name?: string;
  room_id: number;
  room_number?: string;
  room_status?: RoomStatus;
  check_in_date: string;
  check_out_date: string;
  num_guests: number;
  total_amount: number;
  special_requests: string | null;
  status: BookingStatus;
  created_at?: string;
}

export interface HousekeepingTask {
  id: number;
  hotel_id: number;
  room_id: number;
  room_number?: string;
  floor?: number;
  room_status?: RoomStatus;
  room_type_name?: string;
  booking_id: number | null;
  assigned_to: number;
  staff_name?: string;
  assigned_by: number;
  assigned_by_name?: string;
  task_type: TaskType;
  priority: TaskPriority;
  status: TaskStatus;
  notes: string | null;
  staff_remarks: string | null;
  assigned_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export type ComplianceStatus = 'compliant' | 'in_progress' | 'pending_review';
export type PolicyDocStatus = 'verified' | 'in_progress' | 'pending_review';
export type IsoStandardCode = 'ISO 9001' | 'ISO 14001' | 'ISO/IEC 27001' | 'ISO 45001' | 'ISO 22000';

export interface IsoComplianceRecord {
  id: number;
  hotel_id: number | null;
  hotel_name?: string | null;
  hotel_city?: string | null;
  standard_code: IsoStandardCode;
  status: ComplianceStatus;
  checklist_completed: number;
  checklist_total: number;
  evidence_reference: string;
  pending_documentation: string;
  recommendations: string;
  last_review_date: string | null;
  reviewed_by: string | null;
  updated_at: string;
}

export interface IsoPolicyDocument {
  id: number;
  standard_code: IsoStandardCode;
  title: string;
  owner_role: string;
  doc_status: PolicyDocStatus;
  summary: string;
  last_updated: string;
  updated_by: string;
}

export interface ComplianceSummary {
  total: number;
  compliant: number;
  in_progress: number;
  pending_review: number;
  pending_docs_count: number;
  last_review_date: string | null;
}

