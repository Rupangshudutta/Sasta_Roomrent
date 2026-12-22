
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "amenities": {
                  Row: {
                    "icon": string,"id": number,"is_active": boolean,"label": string,"slug": string,"sort_order": number
                  }
                  Insert: {
                    "icon"?: string,"id"?: number,"is_active"?: boolean,"label": string,"slug": string,"sort_order"?: number
                  }
                  Update: {
                    "icon"?: string,"id"?: number,"is_active"?: boolean,"label"?: string,"slug"?: string,"sort_order"?: number
                  }
                  Relationships: [
                    
                  ]
                },"audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"created_at": string,"details": NonNullable<Json>,"entity": string,"entity_id": string,"id": number
                  }
                  Insert: {
                    "action": string,"actor_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"entity": string,"entity_id": string,"id"?: never
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"entity"?: string,"entity_id"?: string,"id"?: never
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_log_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "audit_log_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"booking_token_commissions": {
                  Row: {
                    "fixed_at": string,"payment_id": string,"rate": number,"source": string
                  }
                  Insert: {
                    "fixed_at"?: string,"payment_id": string,"rate": number,"source": string
                  }
                  Update: {
                    "fixed_at"?: string,"payment_id"?: string,"rate"?: number,"source"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "booking_token_commissions_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: true
      referencedRelation: "owner_token_earnings"
      referencedColumns: ["payment_id"]
    },{
      foreignKeyName: "booking_token_commissions_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: true
      referencedRelation: "payments"
      referencedColumns: ["id"]
    }
                  ]
                },"bookings": {
                  Row: {
                    "cancel_reason": string | null,"created_at": string,"decided_at": string | null,"id": string,"lease_months": number,"message": string | null,"monthly_rent": number,"move_in_date": string,"owner_id": string,"owner_note": string | null,"property_id": string,"security_deposit": number,"status": Database["public"]['Enums']["booking_status"],"tenant_id": string,"total_amount": number | null,"updated_at": string
                  }
                  Insert: {
                    "cancel_reason"?: string | null,"created_at"?: string,"decided_at"?: string | null,"id"?: string,"lease_months": number,"message"?: string | null,"monthly_rent": number,"move_in_date": string,"owner_id": string,"owner_note"?: string | null,"property_id": string,"security_deposit"?: number,"status"?: Database["public"]['Enums']["booking_status"],"tenant_id": string,"total_amount"?: never,"updated_at"?: string
                  }
                  Update: {
                    "cancel_reason"?: string | null,"created_at"?: string,"decided_at"?: string | null,"id"?: string,"lease_months"?: number,"message"?: string | null,"monthly_rent"?: number,"move_in_date"?: string,"owner_id"?: string,"owner_note"?: string | null,"property_id"?: string,"security_deposit"?: number,"status"?: Database["public"]['Enums']["booking_status"],"tenant_id"?: string,"total_amount"?: never,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bookings_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "bookings_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "bookings_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"cities": {
                  Row: {
                    "created_at": string,"id": number,"image_url": string | null,"is_active": boolean,"name": string,"slug": string,"sort_order": number,"state": string,"tagline": string | null
                  }
                  Insert: {
                    "created_at"?: string,"id"?: number,"image_url"?: string | null,"is_active"?: boolean,"name": string,"slug": string,"sort_order"?: number,"state": string,"tagline"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"id"?: number,"image_url"?: string | null,"is_active"?: boolean,"name"?: string,"slug"?: string,"sort_order"?: number,"state"?: string,"tagline"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"contact_messages": {
                  Row: {
                    "created_at": string,"email": string,"handled_at": string | null,"handled_by": string | null,"id": number,"interest": Database["public"]['Enums']["contact_interest"],"is_read": boolean,"message": string,"name": string,"phone": string | null
                  }
                  Insert: {
                    "created_at"?: string,"email": string,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: never,"interest"?: Database["public"]['Enums']["contact_interest"],"is_read"?: boolean,"message": string,"name": string,"phone"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"handled_at"?: string | null,"handled_by"?: string | null,"id"?: never,"interest"?: Database["public"]['Enums']["contact_interest"],"is_read"?: boolean,"message"?: string,"name"?: string,"phone"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "contact_messages_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "contact_messages_handled_by_fkey"
      columns: ["handled_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"favorites": {
                  Row: {
                    "created_at": string,"property_id": string,"user_id": string
                  }
                  Insert: {
                    "created_at"?: string,"property_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"property_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "favorites_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "favorites_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "favorites_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"localities": {
                  Row: {
                    "city_id": number,"id": number,"is_popular": boolean,"name": string,"slug": string
                  }
                  Insert: {
                    "city_id": number,"id"?: number,"is_popular"?: boolean,"name": string,"slug": string
                  }
                  Update: {
                    "city_id"?: number,"id"?: number,"is_popular"?: boolean,"name"?: string,"slug"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "localities_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "localities_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "city_listing_stats"
      referencedColumns: ["city_id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "body": string | null,"created_at": string,"href": string | null,"id": number,"read_at": string | null,"title": string,"type": Database["public"]['Enums']["notification_type"],"user_id": string
                  }
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"href"?: string | null,"id"?: never,"read_at"?: string | null,"title": string,"type": Database["public"]['Enums']["notification_type"],"user_id": string
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"href"?: string | null,"id"?: never,"read_at"?: string | null,"title"?: string,"type"?: Database["public"]['Enums']["notification_type"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "notifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"owner_commission_rates": {
                  Row: {
                    "note": string | null,"owner_id": string,"rate": number,"updated_at": string,"updated_by": string | null
                  }
                  Insert: {
                    "note"?: string | null,"owner_id": string,"rate": number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Update: {
                    "note"?: string | null,"owner_id"?: string,"rate"?: number,"updated_at"?: string,"updated_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "owner_commission_rates_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: true
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "owner_commission_rates_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "owner_commission_rates_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "owner_commission_rates_updated_by_fkey"
      columns: ["updated_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"owner_payout_accounts": {
                  Row: {
                    "account_holder_name": string,"bank_account_ciphertext": string | null,"bank_account_last4": string | null,"bank_ifsc": string | null,"created_at": string,"method": Database["public"]['Enums']["payout_method"],"owner_id": string,"updated_at": string,"upi_vpa": string | null,"verification_note": string | null,"verification_status": Database["public"]['Enums']["payout_verification_status"],"verified_at": string | null,"verified_name": string | null
                  }
                  Insert: {
                    "account_holder_name": string,"bank_account_ciphertext"?: string | null,"bank_account_last4"?: string | null,"bank_ifsc"?: string | null,"created_at"?: string,"method": Database["public"]['Enums']["payout_method"],"owner_id": string,"updated_at"?: string,"upi_vpa"?: string | null,"verification_note"?: string | null,"verification_status"?: Database["public"]['Enums']["payout_verification_status"],"verified_at"?: string | null,"verified_name"?: string | null
                  }
                  Update: {
                    "account_holder_name"?: string,"bank_account_ciphertext"?: string | null,"bank_account_last4"?: string | null,"bank_ifsc"?: string | null,"created_at"?: string,"method"?: Database["public"]['Enums']["payout_method"],"owner_id"?: string,"updated_at"?: string,"upi_vpa"?: string | null,"verification_note"?: string | null,"verification_status"?: Database["public"]['Enums']["payout_verification_status"],"verified_at"?: string | null,"verified_name"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "owner_payout_accounts_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: true
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "owner_payout_accounts_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"owner_profiles": {
                  Row: {
                    "about": string | null,"business_name": string | null,"business_type": Database["public"]['Enums']["business_type"] | null,"created_at": string,"experience": string | null,"primary_location": string | null,"tax_id": string | null,"updated_at": string,"user_id": string,"verification_status": Database["public"]['Enums']["verification_status"]
                  }
                  Insert: {
                    "about"?: string | null,"business_name"?: string | null,"business_type"?: Database["public"]['Enums']["business_type"] | null,"created_at"?: string,"experience"?: string | null,"primary_location"?: string | null,"tax_id"?: string | null,"updated_at"?: string,"user_id": string,"verification_status"?: Database["public"]['Enums']["verification_status"]
                  }
                  Update: {
                    "about"?: string | null,"business_name"?: string | null,"business_type"?: Database["public"]['Enums']["business_type"] | null,"created_at"?: string,"experience"?: string | null,"primary_location"?: string | null,"tax_id"?: string | null,"updated_at"?: string,"user_id"?: string,"verification_status"?: Database["public"]['Enums']["verification_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "owner_profiles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "owner_profiles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"owner_token_payouts": {
                  Row: {
                    "amount": number,"booking_id": string,"commission_amount": number,"commission_rate": number,"destination": string | null,"gross_amount": number,"method": Database["public"]['Enums']["payout_method"] | null,"note": string | null,"owner_id": string,"payment_id": string,"reference": string,"sent_at": string,"sent_by": string | null
                  }
                  Insert: {
                    "amount": number,"booking_id": string,"commission_amount": number,"commission_rate": number,"destination"?: string | null,"gross_amount": number,"method"?: Database["public"]['Enums']["payout_method"] | null,"note"?: string | null,"owner_id": string,"payment_id": string,"reference": string,"sent_at"?: string,"sent_by"?: string | null
                  }
                  Update: {
                    "amount"?: number,"booking_id"?: string,"commission_amount"?: number,"commission_rate"?: number,"destination"?: string | null,"gross_amount"?: number,"method"?: Database["public"]['Enums']["payout_method"] | null,"note"?: string | null,"owner_id"?: string,"payment_id"?: string,"reference"?: string,"sent_at"?: string,"sent_by"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "owner_token_payouts_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "owner_token_payouts_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "owner_token_payouts_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "owner_token_payouts_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: true
      referencedRelation: "owner_token_earnings"
      referencedColumns: ["payment_id"]
    },{
      foreignKeyName: "owner_token_payouts_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: true
      referencedRelation: "payments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "owner_token_payouts_sent_by_fkey"
      columns: ["sent_by"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "owner_token_payouts_sent_by_fkey"
      columns: ["sent_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"partner_profiles": {
                  Row: {
                    "created_at": string,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["partner_status"],"updated_at": string,"user_id": string,"work_area": string | null
                  }
                  Insert: {
                    "created_at"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["partner_status"],"updated_at"?: string,"user_id": string,"work_area"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["partner_status"],"updated_at"?: string,"user_id"?: string,"work_area"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "partner_profiles_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "partner_profiles_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "partner_profiles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "partner_profiles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_events": {
                  Row: {
                    "created_at": string,"event_id": string,"event_type": string,"gateway": Database["public"]['Enums']["payment_gateway"],"gateway_order_id": string | null,"gateway_payment_id": string | null,"id": number,"outcome": string | null,"payload": NonNullable<Json>
                  }
                  Insert: {
                    "created_at"?: string,"event_id": string,"event_type": string,"gateway": Database["public"]['Enums']["payment_gateway"],"gateway_order_id"?: string | null,"gateway_payment_id"?: string | null,"id"?: never,"outcome"?: string | null,"payload": NonNullable<Json>
                  }
                  Update: {
                    "created_at"?: string,"event_id"?: string,"event_type"?: string,"gateway"?: Database["public"]['Enums']["payment_gateway"],"gateway_order_id"?: string | null,"gateway_payment_id"?: string | null,"id"?: never,"outcome"?: string | null,"payload"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"payments": {
                  Row: {
                    "amount": number,"booking_id": string,"checkout": Json | null,"created_at": string,"currency": string,"failure_reason": string | null,"gateway": Database["public"]['Enums']["payment_gateway"],"gateway_order_id": string,"gateway_payment_id": string | null,"gateway_signature": string | null,"id": string,"paid_at": string | null,"payee_id": string,"payer_id": string,"purpose": Database["public"]['Enums']["payment_purpose"],"raw": Json | null,"refunded_at": string | null,"status": Database["public"]['Enums']["payment_status"],"updated_at": string,"wallet_amount": number,"wallet_state": Database["public"]['Enums']["wallet_hold_state"]
                  }
                  Insert: {
                    "amount": number,"booking_id": string,"checkout"?: Json | null,"created_at"?: string,"currency"?: string,"failure_reason"?: string | null,"gateway": Database["public"]['Enums']["payment_gateway"],"gateway_order_id": string,"gateway_payment_id"?: string | null,"gateway_signature"?: string | null,"id"?: string,"paid_at"?: string | null,"payee_id": string,"payer_id": string,"purpose": Database["public"]['Enums']["payment_purpose"],"raw"?: Json | null,"refunded_at"?: string | null,"status"?: Database["public"]['Enums']["payment_status"],"updated_at"?: string,"wallet_amount"?: number,"wallet_state"?: Database["public"]['Enums']["wallet_hold_state"]
                  }
                  Update: {
                    "amount"?: number,"booking_id"?: string,"checkout"?: Json | null,"created_at"?: string,"currency"?: string,"failure_reason"?: string | null,"gateway"?: Database["public"]['Enums']["payment_gateway"],"gateway_order_id"?: string,"gateway_payment_id"?: string | null,"gateway_signature"?: string | null,"id"?: string,"paid_at"?: string | null,"payee_id"?: string,"payer_id"?: string,"purpose"?: Database["public"]['Enums']["payment_purpose"],"raw"?: Json | null,"refunded_at"?: string | null,"status"?: Database["public"]['Enums']["payment_status"],"updated_at"?: string,"wallet_amount"?: number,"wallet_state"?: Database["public"]['Enums']["wallet_hold_state"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "payments_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_payee_id_fkey"
      columns: ["payee_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "payments_payee_id_fkey"
      columns: ["payee_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_payer_id_fkey"
      columns: ["payer_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "payments_payer_id_fkey"
      columns: ["payer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_settings": {
                  Row: {
                    "auto_approve_listings": boolean,"booking_token_amount": number,"commission_rate": number,"id": number,"max_photos_per_listing": number,"office_address": string,"payment_gateway": Database["public"]['Enums']["payment_gateway"],"payments_enabled": boolean,"platform_name": string,"referral_min_payout": number,"referral_reward_amount": number,"support_email": string,"support_phone": string,"updated_at": string,"wallet_enabled": boolean,"wallet_owner_min_withdraw": number,"wallet_owner_withdraw_cap": number,"wallet_seeker_spend_cap": number,"whatsapp_number": string,"working_hours": string
                  }
                  Insert: {
                    "auto_approve_listings"?: boolean,"booking_token_amount"?: number,"commission_rate"?: number,"id"?: number,"max_photos_per_listing"?: number,"office_address"?: string,"payment_gateway"?: Database["public"]['Enums']["payment_gateway"],"payments_enabled"?: boolean,"platform_name"?: string,"referral_min_payout"?: number,"referral_reward_amount"?: number,"support_email"?: string,"support_phone"?: string,"updated_at"?: string,"wallet_enabled"?: boolean,"wallet_owner_min_withdraw"?: number,"wallet_owner_withdraw_cap"?: number,"wallet_seeker_spend_cap"?: number,"whatsapp_number"?: string,"working_hours"?: string
                  }
                  Update: {
                    "auto_approve_listings"?: boolean,"booking_token_amount"?: number,"commission_rate"?: number,"id"?: number,"max_photos_per_listing"?: number,"office_address"?: string,"payment_gateway"?: Database["public"]['Enums']["payment_gateway"],"payments_enabled"?: boolean,"platform_name"?: string,"referral_min_payout"?: number,"referral_reward_amount"?: number,"support_email"?: string,"support_phone"?: string,"updated_at"?: string,"wallet_enabled"?: boolean,"wallet_owner_min_withdraw"?: number,"wallet_owner_withdraw_cap"?: number,"wallet_seeker_spend_cap"?: number,"whatsapp_number"?: string,"working_hours"?: string
                  }
                  Relationships: [
                    
                  ]
                },"profiles": {
                  Row: {
                    "avatar_url": string | null,"created_at": string,"deleted_at": string | null,"email": string | null,"first_name": string,"id": string,"is_active": boolean,"last_name": string,"phone": string | null,"referral_code": string | null,"referred_at": string | null,"referred_by": string | null,"role": Database["public"]['Enums']["user_role"],"updated_at": string
                  }
                  Insert: {
                    "avatar_url"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"email"?: string | null,"first_name": string,"id": string,"is_active"?: boolean,"last_name"?: string,"phone"?: string | null,"referral_code"?: string | null,"referred_at"?: string | null,"referred_by"?: string | null,"role"?: Database["public"]['Enums']["user_role"],"updated_at"?: string
                  }
                  Update: {
                    "avatar_url"?: string | null,"created_at"?: string,"deleted_at"?: string | null,"email"?: string | null,"first_name"?: string,"id"?: string,"is_active"?: boolean,"last_name"?: string,"phone"?: string | null,"referral_code"?: string | null,"referred_at"?: string | null,"referred_by"?: string | null,"role"?: Database["public"]['Enums']["user_role"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "profiles_referred_by_fkey"
      columns: ["referred_by"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "profiles_referred_by_fkey"
      columns: ["referred_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"properties": {
                  Row: {
                    "address_line1": string,"address_line2": string | null,"alt_contact_phone": string | null,"approved_at": string | null,"approved_by": string | null,"available_from": string | null,"available_rooms": number,"city_id": number,"contact_phone": string,"created_at": string,"description": string | null,"drinking_allowed": boolean,"electricity_billing": string,"electricity_rate": number | null,"furnishing": Database["public"]['Enums']["furnishing"],"gate_closing_time": string | null,"gender_preference": Database["public"]['Enums']["gender_preference"],"guest_policy": string,"guests_until": string | null,"house_rules": string | null,"id": string,"included_bills": (string)[],"is_demo": boolean,"is_featured": boolean,"latitude": number | null,"locality": string,"longitude": number | null,"maintenance_amount": number,"map_url": string | null,"min_lease_months": number,"owner_id": string,"pincode": string,"property_type": Database["public"]['Enums']["property_type"],"rating_avg": number,"rating_count": number,"rejection_reason": string | null,"rent_amount": number,"search_tsv": unknown,"security_deposit": number,"smoking_allowed": boolean,"state": string,"status": Database["public"]['Enums']["listing_status"],"submitted_at": string | null,"title": string,"total_rooms": number,"updated_at": string,"views_count": number
                  }
                  Insert: {
                    "address_line1": string,"address_line2"?: string | null,"alt_contact_phone"?: string | null,"approved_at"?: string | null,"approved_by"?: string | null,"available_from"?: string | null,"available_rooms"?: number,"city_id": number,"contact_phone": string,"created_at"?: string,"description"?: string | null,"drinking_allowed"?: boolean,"electricity_billing"?: string,"electricity_rate"?: number | null,"furnishing"?: Database["public"]['Enums']["furnishing"],"gate_closing_time"?: string | null,"gender_preference"?: Database["public"]['Enums']["gender_preference"],"guest_policy"?: string,"guests_until"?: string | null,"house_rules"?: string | null,"id"?: string,"included_bills"?: (string)[],"is_demo"?: boolean,"is_featured"?: boolean,"latitude"?: number | null,"locality": string,"longitude"?: number | null,"maintenance_amount"?: number,"map_url"?: string | null,"min_lease_months"?: number,"owner_id": string,"pincode": string,"property_type": Database["public"]['Enums']["property_type"],"rating_avg"?: number,"rating_count"?: number,"rejection_reason"?: string | null,"rent_amount": number,"search_tsv"?: never,"security_deposit"?: number,"smoking_allowed"?: boolean,"state": string,"status"?: Database["public"]['Enums']["listing_status"],"submitted_at"?: string | null,"title": string,"total_rooms"?: number,"updated_at"?: string,"views_count"?: number
                  }
                  Update: {
                    "address_line1"?: string,"address_line2"?: string | null,"alt_contact_phone"?: string | null,"approved_at"?: string | null,"approved_by"?: string | null,"available_from"?: string | null,"available_rooms"?: number,"city_id"?: number,"contact_phone"?: string,"created_at"?: string,"description"?: string | null,"drinking_allowed"?: boolean,"electricity_billing"?: string,"electricity_rate"?: number | null,"furnishing"?: Database["public"]['Enums']["furnishing"],"gate_closing_time"?: string | null,"gender_preference"?: Database["public"]['Enums']["gender_preference"],"guest_policy"?: string,"guests_until"?: string | null,"house_rules"?: string | null,"id"?: string,"included_bills"?: (string)[],"is_demo"?: boolean,"is_featured"?: boolean,"latitude"?: number | null,"locality"?: string,"longitude"?: number | null,"maintenance_amount"?: number,"map_url"?: string | null,"min_lease_months"?: number,"owner_id"?: string,"pincode"?: string,"property_type"?: Database["public"]['Enums']["property_type"],"rating_avg"?: number,"rating_count"?: number,"rejection_reason"?: string | null,"rent_amount"?: number,"search_tsv"?: never,"security_deposit"?: number,"smoking_allowed"?: boolean,"state"?: string,"status"?: Database["public"]['Enums']["listing_status"],"submitted_at"?: string | null,"title"?: string,"total_rooms"?: number,"updated_at"?: string,"views_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "properties_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "properties_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "properties_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "properties_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "city_listing_stats"
      referencedColumns: ["city_id"]
    },{
      foreignKeyName: "properties_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "properties_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"property_amenities": {
                  Row: {
                    "amenity_id": number,"property_id": string
                  }
                  Insert: {
                    "amenity_id": number,"property_id": string
                  }
                  Update: {
                    "amenity_id"?: number,"property_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "property_amenities_amenity_id_fkey"
      columns: ["amenity_id"]
isOneToOne: false
      referencedRelation: "amenities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "property_amenities_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    }
                  ]
                },"property_photos": {
                  Row: {
                    "bytes": number | null,"created_at": string,"height": number | null,"id": string,"is_primary": boolean,"phash": string | null,"property_id": string,"sort_order": number,"storage_path": string,"width": number | null
                  }
                  Insert: {
                    "bytes"?: number | null,"created_at"?: string,"height"?: number | null,"id"?: string,"is_primary"?: boolean,"phash"?: string | null,"property_id": string,"sort_order"?: number,"storage_path": string,"width"?: number | null
                  }
                  Update: {
                    "bytes"?: number | null,"created_at"?: string,"height"?: number | null,"id"?: string,"is_primary"?: boolean,"phash"?: string | null,"property_id"?: string,"sort_order"?: number,"storage_path"?: string,"width"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "property_photos_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    }
                  ]
                },"rate_limits": {
                  Row: {
                    "hits": number,"key": string,"updated_at": string,"window_start": string
                  }
                  Insert: {
                    "hits"?: number,"key": string,"updated_at"?: string,"window_start"?: string
                  }
                  Update: {
                    "hits"?: number,"key"?: string,"updated_at"?: string,"window_start"?: string
                  }
                  Relationships: [
                    
                  ]
                },"referral_leads": {
                  Row: {
                    "admin_note": string | null,"area": string | null,"created_at": string,"id": string,"matched_owner_id": string | null,"notes": string | null,"owner_name": string,"owner_phone": string,"partner_id": string,"status": Database["public"]['Enums']["referral_lead_status"],"updated_at": string
                  }
                  Insert: {
                    "admin_note"?: string | null,"area"?: string | null,"created_at"?: string,"id"?: string,"matched_owner_id"?: string | null,"notes"?: string | null,"owner_name": string,"owner_phone": string,"partner_id": string,"status"?: Database["public"]['Enums']["referral_lead_status"],"updated_at"?: string
                  }
                  Update: {
                    "admin_note"?: string | null,"area"?: string | null,"created_at"?: string,"id"?: string,"matched_owner_id"?: string | null,"notes"?: string | null,"owner_name"?: string,"owner_phone"?: string,"partner_id"?: string,"status"?: Database["public"]['Enums']["referral_lead_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "referral_leads_matched_owner_id_fkey"
      columns: ["matched_owner_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "referral_leads_matched_owner_id_fkey"
      columns: ["matched_owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "referral_leads_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "referral_leads_partner_id_fkey"
      columns: ["partner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"referral_payouts": {
                  Row: {
                    "amount": number,"destination": string,"id": string,"method": Database["public"]['Enums']["payout_method"],"paid_at": string,"paid_by": string | null,"recipient_id": string,"reference": string,"reward_count": number
                  }
                  Insert: {
                    "amount": number,"destination": string,"id"?: string,"method": Database["public"]['Enums']["payout_method"],"paid_at"?: string,"paid_by"?: string | null,"recipient_id": string,"reference": string,"reward_count": number
                  }
                  Update: {
                    "amount"?: number,"destination"?: string,"id"?: string,"method"?: Database["public"]['Enums']["payout_method"],"paid_at"?: string,"paid_by"?: string | null,"recipient_id"?: string,"reference"?: string,"reward_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "referral_payouts_paid_by_fkey"
      columns: ["paid_by"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "referral_payouts_paid_by_fkey"
      columns: ["paid_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "referral_payouts_recipient_id_fkey"
      columns: ["recipient_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "referral_payouts_recipient_id_fkey"
      columns: ["recipient_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"referral_rewards": {
                  Row: {
                    "amount": number,"created_at": string,"id": string,"lead_id": string | null,"owner_label": string,"payout_id": string | null,"property_id": string | null,"referred_owner_id": string,"referrer_id": string,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"source": Database["public"]['Enums']["referral_source"],"status": Database["public"]['Enums']["referral_reward_status"],"updated_at": string
                  }
                  Insert: {
                    "amount": number,"created_at"?: string,"id"?: string,"lead_id"?: string | null,"owner_label": string,"payout_id"?: string | null,"property_id"?: string | null,"referred_owner_id": string,"referrer_id": string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"source": Database["public"]['Enums']["referral_source"],"status"?: Database["public"]['Enums']["referral_reward_status"],"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"id"?: string,"lead_id"?: string | null,"owner_label"?: string,"payout_id"?: string | null,"property_id"?: string | null,"referred_owner_id"?: string,"referrer_id"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"source"?: Database["public"]['Enums']["referral_source"],"status"?: Database["public"]['Enums']["referral_reward_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "referral_rewards_lead_id_fkey"
      columns: ["lead_id"]
isOneToOne: false
      referencedRelation: "referral_leads"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "referral_rewards_payout_id_fkey"
      columns: ["payout_id"]
isOneToOne: false
      referencedRelation: "referral_payouts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "referral_rewards_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "referral_rewards_referred_owner_id_fkey"
      columns: ["referred_owner_id"]
isOneToOne: true
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "referral_rewards_referred_owner_id_fkey"
      columns: ["referred_owner_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "referral_rewards_referrer_id_fkey"
      columns: ["referrer_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "referral_rewards_referrer_id_fkey"
      columns: ["referrer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "referral_rewards_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "referral_rewards_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"reviews": {
                  Row: {
                    "booking_id": string,"comment": string | null,"created_at": string,"hidden_reason": string | null,"id": string,"is_visible": boolean,"property_id": string,"rating": number,"tenant_id": string,"title": string | null,"updated_at": string
                  }
                  Insert: {
                    "booking_id": string,"comment"?: string | null,"created_at"?: string,"hidden_reason"?: string | null,"id"?: string,"is_visible"?: boolean,"property_id": string,"rating": number,"tenant_id": string,"title"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "booking_id"?: string,"comment"?: string | null,"created_at"?: string,"hidden_reason"?: string | null,"id"?: string,"is_visible"?: boolean,"property_id"?: string,"rating"?: number,"tenant_id"?: string,"title"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reviews_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reviews_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reviews_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "reviews_tenant_id_fkey"
      columns: ["tenant_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"wallet_entries": {
                  Row: {
                    "amount": number,"balance_after": number,"created_at": string,"created_by": string | null,"id": number,"kind": Database["public"]['Enums']["wallet_entry_kind"],"note": string | null,"payment_id": string | null,"reward_id": string | null,"user_id": string,"withdrawal_id": string | null
                  }
                  Insert: {
                    "amount": number,"balance_after": number,"created_at"?: string,"created_by"?: string | null,"id"?: never,"kind": Database["public"]['Enums']["wallet_entry_kind"],"note"?: string | null,"payment_id"?: string | null,"reward_id"?: string | null,"user_id": string,"withdrawal_id"?: string | null
                  }
                  Update: {
                    "amount"?: number,"balance_after"?: number,"created_at"?: string,"created_by"?: string | null,"id"?: never,"kind"?: Database["public"]['Enums']["wallet_entry_kind"],"note"?: string | null,"payment_id"?: string | null,"reward_id"?: string | null,"user_id"?: string,"withdrawal_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "wallet_entries_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "wallet_entries_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wallet_entries_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "owner_token_earnings"
      referencedColumns: ["payment_id"]
    },{
      foreignKeyName: "wallet_entries_payment_id_fkey"
      columns: ["payment_id"]
isOneToOne: false
      referencedRelation: "payments"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wallet_entries_reward_id_fkey"
      columns: ["reward_id"]
isOneToOne: false
      referencedRelation: "referral_rewards"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wallet_entries_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "wallets"
      referencedColumns: ["user_id"]
    },{
      foreignKeyName: "wallet_entries_withdrawal_id_fkey"
      columns: ["withdrawal_id"]
isOneToOne: false
      referencedRelation: "wallet_withdrawals"
      referencedColumns: ["id"]
    }
                  ]
                },"wallet_withdrawals": {
                  Row: {
                    "amount": number,"destination": string,"id": string,"method": Database["public"]['Enums']["payout_method"],"reference": string | null,"requested_at": string,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["wallet_withdrawal_status"],"user_id": string
                  }
                  Insert: {
                    "amount": number,"destination": string,"id"?: string,"method": Database["public"]['Enums']["payout_method"],"reference"?: string | null,"requested_at"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["wallet_withdrawal_status"],"user_id": string
                  }
                  Update: {
                    "amount"?: number,"destination"?: string,"id"?: string,"method"?: Database["public"]['Enums']["payout_method"],"reference"?: string | null,"requested_at"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["wallet_withdrawal_status"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "wallet_withdrawals_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "wallet_withdrawals_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wallet_withdrawals_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "wallet_withdrawals_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"wallets": {
                  Row: {
                    "balance": number,"created_at": string,"frozen_at": string | null,"frozen_by": string | null,"frozen_reason": string | null,"is_frozen": boolean,"updated_at": string,"user_id": string
                  }
                  Insert: {
                    "balance"?: number,"created_at"?: string,"frozen_at"?: string | null,"frozen_by"?: string | null,"frozen_reason"?: string | null,"is_frozen"?: boolean,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "balance"?: number,"created_at"?: string,"frozen_at"?: string | null,"frozen_by"?: string | null,"frozen_reason"?: string | null,"is_frozen"?: boolean,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "wallets_frozen_by_fkey"
      columns: ["frozen_by"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "wallets_frozen_by_fkey"
      columns: ["frozen_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "wallets_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "wallets_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            "booking_party_names": {
                  Row: {
                    "booking_id": string | null,"owner_first_name": string | null,"owner_last_name": string | null,"tenant_first_name": string | null,"tenant_last_name": string | null
                  }
                  Relationships: [
                    
                  ]
                },"city_listing_stats": {
                  Row: {
                    "avg_rating": number | null,"city_id": number | null,"image_url": string | null,"listing_count": number | null,"min_rent": number | null,"name": string | null,"slug": string | null,"sort_order": number | null,"state": string | null
                  }
                  Relationships: [
                    
                  ]
                },"locality_listing_stats": {
                  Row: {
                    "city_id": number | null,"is_popular": boolean | null,"listing_count": number | null,"locality_id": number | null,"name": string | null,"slug": string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "localities_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "cities"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "localities_city_id_fkey"
      columns: ["city_id"]
isOneToOne: false
      referencedRelation: "city_listing_stats"
      referencedColumns: ["city_id"]
    }
                  ]
                },"owner_commissions": {
                  Row: {
                    "custom_rate": number | null,"email": string | null,"first_name": string | null,"last_name": string | null,"live_listings": number | null,"note": string | null,"owner_id": string | null,"pending_listings": number | null,"phone": string | null,"rate": number | null,"search": string | null,"updated_at": string | null
                  }
                  Relationships: [
                    
                  ]
                },"owner_public_profiles": {
                  Row: {
                    "avatar_url": string | null,"first_name": string | null,"id": string | null,"last_name": string | null,"member_since": string | null
                  }
                  Insert: {
                           "avatar_url"?: string | null,"first_name"?: string | null,"id"?: string | null,"last_name"?: string | null,"member_since"?: string | null
                         }
                        Update: {
                           "avatar_url"?: string | null,"first_name"?: string | null,"id"?: string | null,"last_name"?: string | null,"member_since"?: string | null
                         }
                        Relationships: [
                    
                  ]
                },"owner_token_earnings": {
                  Row: {
                    "amount": number | null,"booking_id": string | null,"booking_status": Database["public"]['Enums']["booking_status"] | null,"bucket": string | null,"commission_amount": number | null,"commission_rate": number | null,"destination": string | null,"gross_amount": number | null,"method": Database["public"]['Enums']["payout_method"] | null,"note": string | null,"owner_id": string | null,"paid_at": string | null,"payment_id": string | null,"payment_status": Database["public"]['Enums']["payment_status"] | null,"property_id": string | null,"property_title": string | null,"reference": string | null,"sent_at": string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "bookings_property_id_fkey"
      columns: ["property_id"]
isOneToOne: false
      referencedRelation: "properties"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payments_payee_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "owner_commissions"
      referencedColumns: ["owner_id"]
    },{
      foreignKeyName: "payments_payee_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"public_reviews": {
                  Row: {
                    "comment": string | null,"created_at": string | null,"id": string | null,"property_id": string | null,"rating": number | null,"reviewer_first_name": string | null,"reviewer_last_initial": string | null,"title": string | null
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "admin_overview_counts":
{ Args: Record<PropertyKey, never>; Returns: {
              "bucket": string,"metric": string,"n": number
            }[]
                           },
"admin_payment_totals":
{ Args: Record<PropertyKey, never>; Returns: {
              "amount": number,"status": Database["public"]['Enums']["payment_status"]
            }[]
                           },
"admin_set_wallet_frozen":
{ Args: { "p_frozen": boolean,"p_reason"?: string,"p_user_id": string }; Returns: undefined
                           },
"admin_wallet_adjust":
{ Args: { "p_amount": number,"p_reason": string,"p_user_id": string }; Returns: number
                           },
"admin_wallet_totals":
{ Args: Record<PropertyKey, never>; Returns: {
              "frozen_wallets": number,"open_withdrawal_amount": number,"open_withdrawals": number,"paid_withdrawal_amount": number,"spent_on_bookings": number,"total_balance": number,"wallets_with_balance": number
            }[]
                           },
"approve_listing":
{ Args: { "p_property_id": string }; Returns: {
              "address_line1": string,
"address_line2": string | null,
"alt_contact_phone": string | null,
"approved_at": string | null,
"approved_by": string | null,
"available_from": string | null,
"available_rooms": number,
"city_id": number,
"contact_phone": string,
"created_at": string,
"description": string | null,
"drinking_allowed": boolean,
"electricity_billing": string,
"electricity_rate": number | null,
"furnishing": Database["public"]['Enums']["furnishing"],
"gate_closing_time": string | null,
"gender_preference": Database["public"]['Enums']["gender_preference"],
"guest_policy": string,
"guests_until": string | null,
"house_rules": string | null,
"id": string,
"included_bills": (string)[],
"is_demo": boolean,
"is_featured": boolean,
"latitude": number | null,
"locality": string,
"longitude": number | null,
"maintenance_amount": number,
"map_url": string | null,
"min_lease_months": number,
"owner_id": string,
"pincode": string,
"property_type": Database["public"]['Enums']["property_type"],
"rating_avg": number,
"rating_count": number,
"rejection_reason": string | null,
"rent_amount": number,
"search_tsv": unknown,
"security_deposit": number,
"smoking_allowed": boolean,
"state": string,
"status": Database["public"]['Enums']["listing_status"],
"submitted_at": string | null,
"title": string,
"total_rooms": number,
"updated_at": string,
"views_count": number
            }
                          SetofOptions: {
        from: "*"
        to: "properties"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_wallet_withdrawal":
{ Args: { "p_withdrawal_id": string }; Returns: undefined
                           },
"consume_rate_limit":
{ Args: { "p_key": string,"p_limit": number,"p_window_seconds": number }; Returns: boolean
                           },
"current_user_role":
{ Args: Record<PropertyKey, never>; Returns: Database["public"]['Enums']["user_role"]
                           },
"delete_account_data":
{ Args: { "p_user_id": string }; Returns: (string)[]
                           },
"get_booking_contacts":
{ Args: { "p_booking_id": string }; Returns: {
              "email": string,"full_name": string,"party": string,"phone": string
            }[]
                           },
"increment_property_view":
{ Args: { "p_property_id": string }; Returns: undefined
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"is_privileged_session":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"listing_photo_matches":
{ Args: { "p_property_id": string }; Returns: {
              "distance": number,"match_photo_id": string,"match_property_id": string,"match_property_status": Database["public"]['Enums']["listing_status"],"match_property_title": string,"match_storage_path": string,"photo_id": string,"same_owner": boolean
            }[]
                           },
"mark_contact_message":
{ Args: { "p_id": number,"p_read": boolean }; Returns: undefined
                           },
"my_booking_counts":
{ Args: { "p_party": string }; Returns: {
              "n": number,"status": Database["public"]['Enums']["booking_status"]
            }[]
                           },
"my_referral_totals":
{ Args: Record<PropertyKey, never>; Returns: {
              "approved_amount": number,"owners_referred": number,"paid_amount": number,"pending_amount": number
            }[]
                           },
"notify_user":
{ Args: { "p_body"?: string,"p_href"?: string,"p_title": string,"p_type": Database["public"]['Enums']["notification_type"],"p_user_id": string }; Returns: undefined
                           },
"owner_token_totals":
{ Args: Record<PropertyKey, never>; Returns: {
              "bucket": string,"commission": number,"gross": number,"n": number,"total": number
            }[]
                           },
"phone_belongs_to_other_account":
{ Args: { "p_email": string,"p_phone": string }; Returns: boolean
                           },
"purge_rate_limits":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"referral_code_exists":
{ Args: { "p_code": string }; Returns: boolean
                           },
"reject_listing":
{ Args: { "p_property_id": string,"p_reason": string }; Returns: {
              "address_line1": string,
"address_line2": string | null,
"alt_contact_phone": string | null,
"approved_at": string | null,
"approved_by": string | null,
"available_from": string | null,
"available_rooms": number,
"city_id": number,
"contact_phone": string,
"created_at": string,
"description": string | null,
"drinking_allowed": boolean,
"electricity_billing": string,
"electricity_rate": number | null,
"furnishing": Database["public"]['Enums']["furnishing"],
"gate_closing_time": string | null,
"gender_preference": Database["public"]['Enums']["gender_preference"],
"guest_policy": string,
"guests_until": string | null,
"house_rules": string | null,
"id": string,
"included_bills": (string)[],
"is_demo": boolean,
"is_featured": boolean,
"latitude": number | null,
"locality": string,
"longitude": number | null,
"maintenance_amount": number,
"map_url": string | null,
"min_lease_months": number,
"owner_id": string,
"pincode": string,
"property_type": Database["public"]['Enums']["property_type"],
"rating_avg": number,
"rating_count": number,
"rejection_reason": string | null,
"rent_amount": number,
"search_tsv": unknown,
"security_deposit": number,
"smoking_allowed": boolean,
"state": string,
"status": Database["public"]['Enums']["listing_status"],
"submitted_at": string | null,
"title": string,
"total_rooms": number,
"updated_at": string,
"views_count": number
            }
                          SetofOptions: {
        from: "*"
        to: "properties"
        isOneToOne: true
        isSetofReturn: false
      } },
"release_expired_pending_signups":
{ Args: { "p_limit"?: number }; Returns: number
                           },
"release_stale_wallet_holds":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"request_city":
{ Args: { "p_name": string,"p_state": string }; Returns: number
                           },
"request_wallet_withdrawal":
{ Args: { "p_amount": number }; Returns: string
                           },
"review_partner":
{ Args: { "p_note"?: string,"p_status": Database["public"]['Enums']["partner_status"],"p_user_id": string }; Returns: undefined
                           },
"review_referral_reward":
{ Args: { "p_approve": boolean,"p_note"?: string,"p_reward_id": string }; Returns: undefined
                           },
"review_wallet_withdrawal":
{ Args: { "p_note"?: string,"p_paid": boolean,"p_reference"?: string,"p_withdrawal_id": string }; Returns: undefined
                           },
"search_listing_cards":
{ Args: { "p_amenities"?: (string)[],"p_city"?: string,"p_furnishing"?: (Database["public"]['Enums']["furnishing"])[],"p_gender"?: Database["public"]['Enums']["gender_preference"],"p_limit"?: number,"p_max_rent"?: number,"p_min_rating"?: number,"p_min_rent"?: number,"p_offset"?: number,"p_q"?: string,"p_sort"?: string,"p_types"?: (Database["public"]['Enums']["property_type"])[] }; Returns: Json
                           },
"search_properties":
{ Args: { "p_amenities"?: (string)[],"p_city"?: string,"p_furnishing"?: (Database["public"]['Enums']["furnishing"])[],"p_gender"?: Database["public"]['Enums']["gender_preference"],"p_limit"?: number,"p_max_rent"?: number,"p_min_rating"?: number,"p_min_rent"?: number,"p_offset"?: number,"p_q"?: string,"p_sort"?: string,"p_types"?: (Database["public"]['Enums']["property_type"])[] }; Returns: {
              "property_id": string,"total_count": number
            }[]
                           },
"set_listing_featured":
{ Args: { "p_featured": boolean,"p_property_id": string }; Returns: undefined
                           },
"set_review_visibility":
{ Args: { "p_reason"?: string,"p_review_id": string,"p_visible": boolean }; Returns: undefined
                           },
"set_user_active":
{ Args: { "p_active": boolean,"p_reason"?: string,"p_user_id": string }; Returns: undefined
                           },
"set_user_role":
{ Args: { "p_role": Database["public"]['Enums']["user_role"],"p_user_id": string }; Returns: undefined
                           },
"update_referral_lead":
{ Args: { "p_lead_id": string,"p_note"?: string,"p_status": Database["public"]['Enums']["referral_lead_status"] }; Returns: undefined
                           },
"write_audit":
{ Args: { "p_action": string,"p_details"?: Json,"p_entity": string,"p_entity_id": string }; Returns: undefined
                           }
          }
          Enums: {
            "booking_status": "pending"|"accepted"|"rejected"|"cancelled"|"active"|"completed","business_type": "individual"|"company"|"agency"|"broker","contact_interest": "pg"|"shared"|"single"|"flat"|"owner"|"other","furnishing": "furnished"|"semi_furnished"|"unfurnished","gender_preference": "any"|"male"|"female","listing_status": "draft"|"pending"|"approved"|"rejected"|"inactive","notification_type": "listing_approved"|"listing_rejected"|"booking_requested"|"booking_accepted"|"booking_rejected"|"booking_cancelled"|"booking_activated"|"booking_completed"|"review_received"|"system","partner_status": "pending"|"approved"|"rejected"|"suspended","payment_gateway": "razorpay"|"paysharp"|"cashfree"|"zoho","payment_purpose": "booking_token"|"security_deposit"|"rent","payment_status": "created"|"paid"|"failed"|"refunded","payout_method": "bank_account"|"upi","payout_verification_status": "unverified"|"verified"|"failed","property_type": "pg"|"shared_room"|"single_room"|"flat"|"hostel","referral_lead_status": "submitted"|"contacted"|"joined"|"rejected","referral_reward_status": "pending"|"approved"|"rejected"|"paid","referral_source": "code"|"lead","user_role": "tenant"|"owner"|"admin"|"partner","verification_status": "pending"|"verified"|"rejected","wallet_entry_kind": "reward"|"reward_reversal"|"booking_spend"|"booking_release"|"booking_return"|"withdrawal"|"withdrawal_reversal"|"admin_credit"|"admin_debit"|"account_closed","wallet_hold_state": "none"|"held"|"released"|"spent"|"returned","wallet_withdrawal_status": "requested"|"paid"|"rejected"|"cancelled"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "booking_status": ["pending", "accepted", "rejected", "cancelled", "active", "completed"],"business_type": ["individual", "company", "agency", "broker"],"contact_interest": ["pg", "shared", "single", "flat", "owner", "other"],"furnishing": ["furnished", "semi_furnished", "unfurnished"],"gender_preference": ["any", "male", "female"],"listing_status": ["draft", "pending", "approved", "rejected", "inactive"],"notification_type": ["listing_approved", "listing_rejected", "booking_requested", "booking_accepted", "booking_rejected", "booking_cancelled", "booking_activated", "booking_completed", "review_received", "system"],"partner_status": ["pending", "approved", "rejected", "suspended"],"payment_gateway": ["razorpay", "paysharp", "cashfree", "zoho"],"payment_purpose": ["booking_token", "security_deposit", "rent"],"payment_status": ["created", "paid", "failed", "refunded"],"payout_method": ["bank_account", "upi"],"payout_verification_status": ["unverified", "verified", "failed"],"property_type": ["pg", "shared_room", "single_room", "flat", "hostel"],"referral_lead_status": ["submitted", "contacted", "joined", "rejected"],"referral_reward_status": ["pending", "approved", "rejected", "paid"],"referral_source": ["code", "lead"],"user_role": ["tenant", "owner", "admin", "partner"],"verification_status": ["pending", "verified", "rejected"],"wallet_entry_kind": ["reward", "reward_reversal", "booking_spend", "booking_release", "booking_return", "withdrawal", "withdrawal_reversal", "admin_credit", "admin_debit", "account_closed"],"wallet_hold_state": ["none", "held", "released", "spent", "returned"],"wallet_withdrawal_status": ["requested", "paid", "rejected", "cancelled"]
          }
        }
} as const
