
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "admin_permissions": {
                  Row: {
                    "code": string,"description": string,"id": number,"module": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"description": string,"id"?: never,"module": string
                  }
                  Update: {
                    "code"?: string,"description"?: string,"id"?: never,"module"?: string
                  }
                  Relationships: [
                    
                  ]
                },"admin_role_permissions": {
                  Row: {
                    "permission_id": number,"role_id": number
                  }
                  ComputedFields: never
                  Insert: {
                    "permission_id": number,"role_id": number
                  }
                  Update: {
                    "permission_id"?: number,"role_id"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "admin_role_permissions_permission_id_fkey"
      columns: ["permission_id"]
isOneToOne: false
      referencedRelation: "admin_permissions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "admin_role_permissions_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "admin_roles"
      referencedColumns: ["id"]
    }
                  ]
                },"admin_roles": {
                  Row: {
                    "code": string,"created_at": string,"description": string | null,"id": number,"is_system": boolean,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"created_at"?: string,"description"?: string | null,"id"?: never,"is_system"?: boolean,"name": string
                  }
                  Update: {
                    "code"?: string,"created_at"?: string,"description"?: string | null,"id"?: never,"is_system"?: boolean,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                },"audit_logs": {
                  Row: {
                    "action": string,"actor_id": string | null,"actor_kind": string,"changed_fields": (string)[] | null,"context": NonNullable<Json>,"entity_id": string | null,"entity_table": string | null,"id": number,"new_data": Json | null,"occurred_at": string,"old_data": Json | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"actor_kind": string,"changed_fields"?: (string)[] | null,"context"?: NonNullable<Json>,"entity_id"?: string | null,"entity_table"?: string | null,"id"?: never,"new_data"?: Json | null,"occurred_at"?: string,"old_data"?: Json | null
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"actor_kind"?: string,"changed_fields"?: (string)[] | null,"context"?: NonNullable<Json>,"entity_id"?: string | null,"entity_table"?: string | null,"id"?: never,"new_data"?: Json | null,"occurred_at"?: string,"old_data"?: Json | null
                  }
                  Relationships: [
                    
                  ]
                },"bank_accounts": {
                  Row: {
                    "account_masked": string | null,"account_number_enc": string | null,"allow_negative": boolean,"bank_name": string,"collection_channel": string,"country": string,"created_at": string,"created_by": string | null,"crypto_network": string | null,"currency": Database["public"]['Enums']["currency_code"],"holder_name": string | null,"id": string,"is_active": boolean,"name": string,"opening_balance": number,"public_payment_details": NonNullable<Json>,"purpose": string,"show_in_payment_instructions": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_masked"?: string | null,"account_number_enc"?: string | null,"allow_negative"?: boolean,"bank_name": string,"collection_channel"?: string,"country": string,"created_at"?: string,"created_by"?: string | null,"crypto_network"?: string | null,"currency": Database["public"]['Enums']["currency_code"],"holder_name"?: string | null,"id"?: string,"is_active"?: boolean,"name": string,"opening_balance"?: number,"public_payment_details"?: NonNullable<Json>,"purpose": string,"show_in_payment_instructions"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "account_masked"?: string | null,"account_number_enc"?: string | null,"allow_negative"?: boolean,"bank_name"?: string,"collection_channel"?: string,"country"?: string,"created_at"?: string,"created_by"?: string | null,"crypto_network"?: string | null,"currency"?: Database["public"]['Enums']["currency_code"],"holder_name"?: string | null,"id"?: string,"is_active"?: boolean,"name"?: string,"opening_balance"?: number,"public_payment_details"?: NonNullable<Json>,"purpose"?: string,"show_in_payment_instructions"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bank_accounts_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"bank_reconciliations": {
                  Row: {
                    "bank_account_id": string,"computed_balance": number,"created_at": string,"difference": number,"id": string,"note": string | null,"recorded_by": string | null,"statement_balance": number,"statement_date": string,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bank_account_id": string,"computed_balance": number,"created_at"?: string,"difference": number,"id"?: string,"note"?: string | null,"recorded_by"?: string | null,"statement_balance": number,"statement_date": string,"status": string
                  }
                  Update: {
                    "bank_account_id"?: string,"computed_balance"?: number,"created_at"?: string,"difference"?: number,"id"?: string,"note"?: string | null,"recorded_by"?: string | null,"statement_balance"?: number,"statement_date"?: string,"status"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bank_reconciliations_bank_account_id_fkey"
      columns: ["bank_account_id"]
isOneToOne: false
      referencedRelation: "bank_account_balances"
      referencedColumns: ["bank_account_id"]
    },{
      foreignKeyName: "bank_reconciliations_bank_account_id_fkey"
      columns: ["bank_account_id"]
isOneToOne: false
      referencedRelation: "bank_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bank_reconciliations_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"beneficiaries": {
                  Row: {
                    "alias": string | null,"created_at": string,"document_last4": string | null,"document_number_enc": string | null,"document_number_hash": string | null,"document_type": string | null,"first_name": string,"id": string,"is_archived": boolean,"last_name": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "alias"?: string | null,"created_at"?: string,"document_last4"?: string | null,"document_number_enc"?: string | null,"document_number_hash"?: string | null,"document_type"?: string | null,"first_name": string,"id"?: string,"is_archived"?: boolean,"last_name": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "alias"?: string | null,"created_at"?: string,"document_last4"?: string | null,"document_number_enc"?: string | null,"document_number_hash"?: string | null,"document_type"?: string | null,"first_name"?: string,"id"?: string,"is_archived"?: boolean,"last_name"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "beneficiaries_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"beneficiary_accounts": {
                  Row: {
                    "account_last4": string | null,"account_number_enc": string | null,"account_number_hash": string | null,"account_type": Database["public"]['Enums']["ve_account_type"] | null,"bank_code": string | null,"beneficiary_id": string,"change_confirmed_at": string | null,"created_at": string,"created_by": string | null,"crypto_network": string | null,"holder_document_enc": string,"holder_document_last4": string | null,"holder_document_type": string,"id": string,"is_current": boolean,"pago_movil_phone": string | null,"payout_method": string,"superseded_at": string | null,"superseded_by": string | null,"verified_at": string | null,"verified_by": string | null,"version": number,"wallet_address_enc": string | null,"wallet_address_hash": string | null,"wallet_address_hint": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "account_last4"?: string | null,"account_number_enc"?: string | null,"account_number_hash"?: string | null,"account_type"?: Database["public"]['Enums']["ve_account_type"] | null,"bank_code"?: string | null,"beneficiary_id": string,"change_confirmed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"crypto_network"?: string | null,"holder_document_enc": string,"holder_document_last4"?: string | null,"holder_document_type": string,"id"?: string,"is_current"?: boolean,"pago_movil_phone"?: string | null,"payout_method": string,"superseded_at"?: string | null,"superseded_by"?: string | null,"verified_at"?: string | null,"verified_by"?: string | null,"version": number,"wallet_address_enc"?: string | null,"wallet_address_hash"?: string | null,"wallet_address_hint"?: string | null
                  }
                  Update: {
                    "account_last4"?: string | null,"account_number_enc"?: string | null,"account_number_hash"?: string | null,"account_type"?: Database["public"]['Enums']["ve_account_type"] | null,"bank_code"?: string | null,"beneficiary_id"?: string,"change_confirmed_at"?: string | null,"created_at"?: string,"created_by"?: string | null,"crypto_network"?: string | null,"holder_document_enc"?: string,"holder_document_last4"?: string | null,"holder_document_type"?: string,"id"?: string,"is_current"?: boolean,"pago_movil_phone"?: string | null,"payout_method"?: string,"superseded_at"?: string | null,"superseded_by"?: string | null,"verified_at"?: string | null,"verified_by"?: string | null,"version"?: number,"wallet_address_enc"?: string | null,"wallet_address_hash"?: string | null,"wallet_address_hint"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "beneficiary_accounts_bank_code_fkey"
      columns: ["bank_code"]
isOneToOne: false
      referencedRelation: "ve_banks"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "beneficiary_accounts_beneficiary_id_fkey"
      columns: ["beneficiary_id"]
isOneToOne: false
      referencedRelation: "beneficiaries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "beneficiary_accounts_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "beneficiary_accounts_superseded_by_fkey"
      columns: ["superseded_by"]
isOneToOne: false
      referencedRelation: "beneficiary_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "beneficiary_accounts_verified_by_fkey"
      columns: ["verified_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"card_payments": {
                  Row: {
                    "amount": number,"amount_received": number | null,"card_brand": string | null,"card_fingerprint": string | null,"card_last4": string | null,"checkout_session_id": string,"created_at": string,"created_by": string | null,"currency": Database["public"]['Enums']["source_currency"],"expires_at": string,"fee_amount": number | null,"fee_currency": string | null,"id": string,"livemode": boolean,"order_id": string,"payment_intent_id": string | null,"provider": string,"status": string,"succeeded_at": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"amount_received"?: number | null,"card_brand"?: string | null,"card_fingerprint"?: string | null,"card_last4"?: string | null,"checkout_session_id": string,"created_at"?: string,"created_by"?: string | null,"currency": Database["public"]['Enums']["source_currency"],"expires_at": string,"fee_amount"?: number | null,"fee_currency"?: string | null,"id"?: string,"livemode"?: boolean,"order_id": string,"payment_intent_id"?: string | null,"provider"?: string,"status"?: string,"succeeded_at"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "amount"?: number,"amount_received"?: number | null,"card_brand"?: string | null,"card_fingerprint"?: string | null,"card_last4"?: string | null,"checkout_session_id"?: string,"created_at"?: string,"created_by"?: string | null,"currency"?: Database["public"]['Enums']["source_currency"],"expires_at"?: string,"fee_amount"?: number | null,"fee_currency"?: string | null,"id"?: string,"livemode"?: boolean,"order_id"?: string,"payment_intent_id"?: string | null,"provider"?: string,"status"?: string,"succeeded_at"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "card_payments_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "card_payments_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "order_profitability"
      referencedColumns: ["order_id"]
    },{
      foreignKeyName: "card_payments_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "remittance_orders"
      referencedColumns: ["id"]
    }
                  ]
                },"client_devices": {
                  Row: {
                    "device_hash": string,"first_seen": string,"last_seen": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "device_hash": string,"first_seen"?: string,"last_seen"?: string,"user_id": string
                  }
                  Update: {
                    "device_hash"?: string,"first_seen"?: string,"last_seen"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "client_devices_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"commercial_rates": {
                  Row: {
                    "activated_at": string | null,"activated_by": string | null,"created_at": string,"created_by": string | null,"deactivated_at": string | null,"deactivated_by": string | null,"deactivation_reason": string | null,"deviation_acknowledged": boolean,"fee_id": string,"id": string,"margin_percent": number,"notes": string | null,"payout_currency": Database["public"]['Enums']["currency_code"],"rate": number,"reference_rate": number | null,"reference_source_id": number | null,"scheduled_by": string | null,"scheduled_for": string | null,"source_currency": Database["public"]['Enums']["source_currency"],"status": Database["public"]['Enums']["commercial_rate_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "activated_at"?: string | null,"activated_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"deactivated_at"?: string | null,"deactivated_by"?: string | null,"deactivation_reason"?: string | null,"deviation_acknowledged"?: boolean,"fee_id": string,"id"?: string,"margin_percent"?: number,"notes"?: string | null,"payout_currency"?: Database["public"]['Enums']["currency_code"],"rate": number,"reference_rate"?: number | null,"reference_source_id"?: number | null,"scheduled_by"?: string | null,"scheduled_for"?: string | null,"source_currency": Database["public"]['Enums']["source_currency"],"status"?: Database["public"]['Enums']["commercial_rate_status"],"updated_at"?: string
                  }
                  Update: {
                    "activated_at"?: string | null,"activated_by"?: string | null,"created_at"?: string,"created_by"?: string | null,"deactivated_at"?: string | null,"deactivated_by"?: string | null,"deactivation_reason"?: string | null,"deviation_acknowledged"?: boolean,"fee_id"?: string,"id"?: string,"margin_percent"?: number,"notes"?: string | null,"payout_currency"?: Database["public"]['Enums']["currency_code"],"rate"?: number,"reference_rate"?: number | null,"reference_source_id"?: number | null,"scheduled_by"?: string | null,"scheduled_for"?: string | null,"source_currency"?: Database["public"]['Enums']["source_currency"],"status"?: Database["public"]['Enums']["commercial_rate_status"],"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "commercial_rates_activated_by_fkey"
      columns: ["activated_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "commercial_rates_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "commercial_rates_deactivated_by_fkey"
      columns: ["deactivated_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "commercial_rates_fee_id_fkey"
      columns: ["fee_id"]
isOneToOne: false
      referencedRelation: "fees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "commercial_rates_reference_source_id_fkey"
      columns: ["reference_source_id"]
isOneToOne: false
      referencedRelation: "exchange_sources"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "commercial_rates_scheduled_by_fkey"
      columns: ["scheduled_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"commissions": {
                  Row: {
                    "created_at": string,"currency": Database["public"]['Enums']["source_currency"],"fee_amount": number,"fx_margin_amount": number,"id": string,"order_id": string,"recognized_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"currency": Database["public"]['Enums']["source_currency"],"fee_amount": number,"fx_margin_amount"?: number,"id"?: string,"order_id": string,"recognized_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"currency"?: Database["public"]['Enums']["source_currency"],"fee_amount"?: number,"fx_margin_amount"?: number,"id"?: string,"order_id"?: string,"recognized_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "commissions_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "order_profitability"
      referencedColumns: ["order_id"]
    },{
      foreignKeyName: "commissions_order_id_fkey"
      columns: ["order_id"]
isOneToOne: true
      referencedRelation: "remittance_orders"
      referencedColumns: ["id"]
    }
                  ]
                },"daily_fx_reports": {
                  Row: {
                    "created_at": string,"emailed_at": string | null,"emailed_to": (string)[] | null,"error": string | null,"generated_at": string | null,"id": string,"pdf_storage_path": string | null,"proposed_rate_eur": number | null,"proposed_rate_usd": number | null,"report_date": string,"status": Database["public"]['Enums']["report_status"],"summary": Json | null,"timezone": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"emailed_at"?: string | null,"emailed_to"?: (string)[] | null,"error"?: string | null,"generated_at"?: string | null,"id"?: string,"pdf_storage_path"?: string | null,"proposed_rate_eur"?: number | null,"proposed_rate_usd"?: number | null,"report_date": string,"status"?: Database["public"]['Enums']["report_status"],"summary"?: Json | null,"timezone"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"emailed_at"?: string | null,"emailed_to"?: (string)[] | null,"error"?: string | null,"generated_at"?: string | null,"id"?: string,"pdf_storage_path"?: string | null,"proposed_rate_eur"?: number | null,"proposed_rate_usd"?: number | null,"report_date"?: string,"status"?: Database["public"]['Enums']["report_status"],"summary"?: Json | null,"timezone"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"exchange_rate_history": {
                  Row: {
                    "avg_value": number | null,"close_value": number | null,"created_at": string,"id": number,"last_observed_at": string | null,"max_value": number | null,"min_value": number | null,"observation_count": number,"open_value": number | null,"rate_date": string,"source_id": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avg_value"?: number | null,"close_value"?: number | null,"created_at"?: string,"id"?: never,"last_observed_at"?: string | null,"max_value"?: number | null,"min_value"?: number | null,"observation_count"?: number,"open_value"?: number | null,"rate_date": string,"source_id": number,"updated_at"?: string
                  }
                  Update: {
                    "avg_value"?: number | null,"close_value"?: number | null,"created_at"?: string,"id"?: never,"last_observed_at"?: string | null,"max_value"?: number | null,"min_value"?: number | null,"observation_count"?: number,"open_value"?: number | null,"rate_date"?: string,"source_id"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "exchange_rate_history_source_id_fkey"
      columns: ["source_id"]
isOneToOne: false
      referencedRelation: "exchange_sources"
      referencedColumns: ["id"]
    }
                  ]
                },"exchange_rate_observations": {
                  Row: {
                    "base_currency": Database["public"]['Enums']["currency_code"],"created_at": string,"error_message": string | null,"fetched_at": string,"id": number,"method": Database["public"]['Enums']["fx_fetch_method"],"observed_at": string | null,"outcome": string,"quote_currency": Database["public"]['Enums']["currency_code"],"raw_payload": Json | null,"recorded_by": string | null,"source_id": number,"valid_from": string | null,"valid_until": string | null,"value": number | null
                  }
                  ComputedFields: never
                  Insert: {
                    "base_currency": Database["public"]['Enums']["currency_code"],"created_at"?: string,"error_message"?: string | null,"fetched_at"?: string,"id"?: never,"method": Database["public"]['Enums']["fx_fetch_method"],"observed_at"?: string | null,"outcome": string,"quote_currency": Database["public"]['Enums']["currency_code"],"raw_payload"?: Json | null,"recorded_by"?: string | null,"source_id": number,"valid_from"?: string | null,"valid_until"?: string | null,"value"?: number | null
                  }
                  Update: {
                    "base_currency"?: Database["public"]['Enums']["currency_code"],"created_at"?: string,"error_message"?: string | null,"fetched_at"?: string,"id"?: never,"method"?: Database["public"]['Enums']["fx_fetch_method"],"observed_at"?: string | null,"outcome"?: string,"quote_currency"?: Database["public"]['Enums']["currency_code"],"raw_payload"?: Json | null,"recorded_by"?: string | null,"source_id"?: number,"valid_from"?: string | null,"valid_until"?: string | null,"value"?: number | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "exchange_rate_observations_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "exchange_rate_observations_source_id_fkey"
      columns: ["source_id"]
isOneToOne: false
      referencedRelation: "exchange_sources"
      referencedColumns: ["id"]
    }
                  ]
                },"exchange_sources": {
                  Row: {
                    "adapter_key": string,"base_currency": Database["public"]['Enums']["currency_code"],"code": string,"created_at": string,"display_order": number,"docs_url": string | null,"fetch_method": Database["public"]['Enums']["fx_fetch_method"],"id": number,"is_enabled": boolean,"kind": string,"last_attempt_at": string | null,"last_error": string | null,"last_success_at": string | null,"name": string,"notes": string | null,"quote_currency": Database["public"]['Enums']["currency_code"],"refresh_interval_minutes": number,"reliability_score": number,"stale_after_minutes": number,"status": Database["public"]['Enums']["fx_source_status"],"terms_verified": boolean,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "adapter_key": string,"base_currency": Database["public"]['Enums']["currency_code"],"code": string,"created_at"?: string,"display_order"?: number,"docs_url"?: string | null,"fetch_method"?: Database["public"]['Enums']["fx_fetch_method"],"id"?: never,"is_enabled"?: boolean,"kind": string,"last_attempt_at"?: string | null,"last_error"?: string | null,"last_success_at"?: string | null,"name": string,"notes"?: string | null,"quote_currency"?: Database["public"]['Enums']["currency_code"],"refresh_interval_minutes"?: number,"reliability_score"?: number,"stale_after_minutes"?: number,"status"?: Database["public"]['Enums']["fx_source_status"],"terms_verified"?: boolean,"updated_at"?: string
                  }
                  Update: {
                    "adapter_key"?: string,"base_currency"?: Database["public"]['Enums']["currency_code"],"code"?: string,"created_at"?: string,"display_order"?: number,"docs_url"?: string | null,"fetch_method"?: Database["public"]['Enums']["fx_fetch_method"],"id"?: never,"is_enabled"?: boolean,"kind"?: string,"last_attempt_at"?: string | null,"last_error"?: string | null,"last_success_at"?: string | null,"name"?: string,"notes"?: string | null,"quote_currency"?: Database["public"]['Enums']["currency_code"],"refresh_interval_minutes"?: number,"reliability_score"?: number,"stale_after_minutes"?: number,"status"?: Database["public"]['Enums']["fx_source_status"],"terms_verified"?: boolean,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"fees": {
                  Row: {
                    "created_at": string,"created_by": string | null,"fixed_amount": number,"id": string,"is_active": boolean,"max_fee": number | null,"max_send_amount": number,"min_fee": number,"min_send_amount": number,"name": string,"payout_currency": Database["public"]['Enums']["currency_code"],"percent": number,"source_currency": Database["public"]['Enums']["source_currency"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"fixed_amount"?: number,"id"?: string,"is_active"?: boolean,"max_fee"?: number | null,"max_send_amount"?: number,"min_fee"?: number,"min_send_amount"?: number,"name": string,"payout_currency"?: Database["public"]['Enums']["currency_code"],"percent"?: number,"source_currency": Database["public"]['Enums']["source_currency"]
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"fixed_amount"?: number,"id"?: string,"is_active"?: boolean,"max_fee"?: number | null,"max_send_amount"?: number,"min_fee"?: number,"min_send_amount"?: number,"name"?: string,"payout_currency"?: Database["public"]['Enums']["currency_code"],"percent"?: number,"source_currency"?: Database["public"]['Enums']["source_currency"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "fees_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"idempotency_keys": {
                  Row: {
                    "created_at": string,"expires_at": string,"key": string,"request_hash": string,"response": Json | null,"scope": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"expires_at"?: string,"key": string,"request_hash": string,"response"?: Json | null,"scope": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"expires_at"?: string,"key"?: string,"request_hash"?: string,"response"?: Json | null,"scope"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "idempotency_keys_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"identity_verifications": {
                  Row: {
                    "created_at": string,"document_country": string | null,"document_type": string | null,"expires_at": string | null,"id": string,"level": string,"metadata": NonNullable<Json>,"provider": string,"provider_reference": string | null,"rejection_reason": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["kyc_status"],"submitted_at": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"document_country"?: string | null,"document_type"?: string | null,"expires_at"?: string | null,"id"?: string,"level"?: string,"metadata"?: NonNullable<Json>,"provider"?: string,"provider_reference"?: string | null,"rejection_reason"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["kyc_status"],"submitted_at"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"document_country"?: string | null,"document_type"?: string | null,"expires_at"?: string | null,"id"?: string,"level"?: string,"metadata"?: NonNullable<Json>,"provider"?: string,"provider_reference"?: string | null,"rejection_reason"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["kyc_status"],"submitted_at"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "identity_verifications_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "identity_verifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"incident_events": {
                  Row: {
                    "body": string | null,"created_at": string,"created_by": string | null,"from_status": Database["public"]['Enums']["incident_status"] | null,"id": number,"incident_id": string,"kind": string,"to_status": Database["public"]['Enums']["incident_status"] | null
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string | null,"created_at"?: string,"created_by"?: string | null,"from_status"?: Database["public"]['Enums']["incident_status"] | null,"id"?: never,"incident_id": string,"kind": string,"to_status"?: Database["public"]['Enums']["incident_status"] | null
                  }
                  Update: {
                    "body"?: string | null,"created_at"?: string,"created_by"?: string | null,"from_status"?: Database["public"]['Enums']["incident_status"] | null,"id"?: never,"incident_id"?: string,"kind"?: string,"to_status"?: Database["public"]['Enums']["incident_status"] | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "incident_events_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "incident_events_incident_id_fkey"
      columns: ["incident_id"]
isOneToOne: false
      referencedRelation: "incidents"
      referencedColumns: ["id"]
    }
                  ]
                },"incidents": {
                  Row: {
                    "assigned_to": string | null,"category": string,"created_at": string,"description": string,"id": string,"opened_by": string | null,"order_id": string | null,"reference": string,"resolution": string | null,"resolved_at": string | null,"resolved_by": string | null,"severity": Database["public"]['Enums']["incident_severity"],"status": Database["public"]['Enums']["incident_status"],"title": string,"updated_at": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to"?: string | null,"category": string,"created_at"?: string,"description": string,"id"?: string,"opened_by"?: string | null,"order_id"?: string | null,"reference"?: string,"resolution"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"severity"?: Database["public"]['Enums']["incident_severity"],"status"?: Database["public"]['Enums']["incident_status"],"title": string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Update: {
                    "assigned_to"?: string | null,"category"?: string,"created_at"?: string,"description"?: string,"id"?: string,"opened_by"?: string | null,"order_id"?: string | null,"reference"?: string,"resolution"?: string | null,"resolved_at"?: string | null,"resolved_by"?: string | null,"severity"?: Database["public"]['Enums']["incident_severity"],"status"?: Database["public"]['Enums']["incident_status"],"title"?: string,"updated_at"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "incidents_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "incidents_opened_by_fkey"
      columns: ["opened_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "incidents_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "order_profitability"
      referencedColumns: ["order_id"]
    },{
      foreignKeyName: "incidents_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "remittance_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "incidents_resolved_by_fkey"
      columns: ["resolved_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "incidents_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"ledger_accounts": {
                  Row: {
                    "code": string,"currency": Database["public"]['Enums']["currency_code"],"description": string | null,"name": string,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"currency": Database["public"]['Enums']["currency_code"],"description"?: string | null,"name": string,"type": string
                  }
                  Update: {
                    "code"?: string,"currency"?: Database["public"]['Enums']["currency_code"],"description"?: string | null,"name"?: string,"type"?: string
                  }
                  Relationships: [
                    
                  ]
                },"ledger_entries": {
                  Row: {
                    "account_code": string,"amount": number,"created_at": string,"currency": Database["public"]['Enums']["currency_code"],"id": number,"order_id": string | null,"side": Database["public"]['Enums']["ledger_side"],"transaction_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_code": string,"amount": number,"created_at"?: string,"currency": Database["public"]['Enums']["currency_code"],"id"?: never,"order_id"?: string | null,"side": Database["public"]['Enums']["ledger_side"],"transaction_id": string
                  }
                  Update: {
                    "account_code"?: string,"amount"?: number,"created_at"?: string,"currency"?: Database["public"]['Enums']["currency_code"],"id"?: never,"order_id"?: string | null,"side"?: Database["public"]['Enums']["ledger_side"],"transaction_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "ledger_entries_account_code_fkey"
      columns: ["account_code"]
isOneToOne: false
      referencedRelation: "ledger_account_balances"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "ledger_entries_account_code_fkey"
      columns: ["account_code"]
isOneToOne: false
      referencedRelation: "ledger_accounts"
      referencedColumns: ["code"]
    },{
      foreignKeyName: "ledger_entries_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "order_profitability"
      referencedColumns: ["order_id"]
    },{
      foreignKeyName: "ledger_entries_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "remittance_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ledger_entries_transaction_id_fkey"
      columns: ["transaction_id"]
isOneToOne: false
      referencedRelation: "ledger_transactions"
      referencedColumns: ["id"]
    }
                  ]
                },"ledger_transactions": {
                  Row: {
                    "description": string,"id": string,"movement_id": string | null,"order_id": string | null,"posted_at": string,"posted_by": string | null,"reference": string,"reversal_of_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "description": string,"id"?: string,"movement_id"?: string | null,"order_id"?: string | null,"posted_at"?: string,"posted_by"?: string | null,"reference"?: string,"reversal_of_id"?: string | null
                  }
                  Update: {
                    "description"?: string,"id"?: string,"movement_id"?: string | null,"order_id"?: string | null,"posted_at"?: string,"posted_by"?: string | null,"reference"?: string,"reversal_of_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "ledger_transactions_movement_id_fkey"
      columns: ["movement_id"]
isOneToOne: false
      referencedRelation: "treasury_movements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ledger_transactions_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "order_profitability"
      referencedColumns: ["order_id"]
    },{
      foreignKeyName: "ledger_transactions_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "remittance_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ledger_transactions_posted_by_fkey"
      columns: ["posted_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "ledger_transactions_reversal_of_id_fkey"
      columns: ["reversal_of_id"]
isOneToOne: true
      referencedRelation: "ledger_transactions"
      referencedColumns: ["id"]
    }
                  ]
                },"liquidity_reservations": {
                  Row: {
                    "amount": number,"bank_account_id": string,"consumed_at": string | null,"consumed_movement_id": string | null,"created_at": string,"created_by": string | null,"id": string,"order_id": string,"release_reason": string | null,"released_at": string | null,"released_by": string | null,"status": Database["public"]['Enums']["reservation_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"bank_account_id": string,"consumed_at"?: string | null,"consumed_movement_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"order_id": string,"release_reason"?: string | null,"released_at"?: string | null,"released_by"?: string | null,"status"?: Database["public"]['Enums']["reservation_status"]
                  }
                  Update: {
                    "amount"?: number,"bank_account_id"?: string,"consumed_at"?: string | null,"consumed_movement_id"?: string | null,"created_at"?: string,"created_by"?: string | null,"id"?: string,"order_id"?: string,"release_reason"?: string | null,"released_at"?: string | null,"released_by"?: string | null,"status"?: Database["public"]['Enums']["reservation_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "liquidity_reservations_bank_account_id_fkey"
      columns: ["bank_account_id"]
isOneToOne: false
      referencedRelation: "bank_account_balances"
      referencedColumns: ["bank_account_id"]
    },{
      foreignKeyName: "liquidity_reservations_bank_account_id_fkey"
      columns: ["bank_account_id"]
isOneToOne: false
      referencedRelation: "bank_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "liquidity_reservations_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "liquidity_reservations_movement_fk"
      columns: ["consumed_movement_id"]
isOneToOne: false
      referencedRelation: "treasury_movements"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "liquidity_reservations_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "order_profitability"
      referencedColumns: ["order_id"]
    },{
      foreignKeyName: "liquidity_reservations_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "remittance_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "liquidity_reservations_released_by_fkey"
      columns: ["released_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"notifications": {
                  Row: {
                    "body": string,"channel": Database["public"]['Enums']["notification_channel"],"created_at": string,"data": NonNullable<Json>,"error": string | null,"id": string,"order_id": string | null,"read_at": string | null,"sent_at": string | null,"title": string,"type": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body": string,"channel"?: Database["public"]['Enums']["notification_channel"],"created_at"?: string,"data"?: NonNullable<Json>,"error"?: string | null,"id"?: string,"order_id"?: string | null,"read_at"?: string | null,"sent_at"?: string | null,"title": string,"type": string,"user_id": string
                  }
                  Update: {
                    "body"?: string,"channel"?: Database["public"]['Enums']["notification_channel"],"created_at"?: string,"data"?: NonNullable<Json>,"error"?: string | null,"id"?: string,"order_id"?: string | null,"read_at"?: string | null,"sent_at"?: string | null,"title"?: string,"type"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "order_profitability"
      referencedColumns: ["order_id"]
    },{
      foreignKeyName: "notifications_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "remittance_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"order_status_history": {
                  Row: {
                    "changed_by": string | null,"created_at": string,"from_status": Database["public"]['Enums']["order_status"] | null,"id": number,"order_id": string,"reason": string | null,"to_status": Database["public"]['Enums']["order_status"]
                  }
                  ComputedFields: never
                  Insert: {
                    "changed_by"?: string | null,"created_at"?: string,"from_status"?: Database["public"]['Enums']["order_status"] | null,"id"?: never,"order_id": string,"reason"?: string | null,"to_status": Database["public"]['Enums']["order_status"]
                  }
                  Update: {
                    "changed_by"?: string | null,"created_at"?: string,"from_status"?: Database["public"]['Enums']["order_status"] | null,"id"?: never,"order_id"?: string,"reason"?: string | null,"to_status"?: Database["public"]['Enums']["order_status"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "order_status_history_changed_by_fkey"
      columns: ["changed_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "order_status_history_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "order_profitability"
      referencedColumns: ["order_id"]
    },{
      foreignKeyName: "order_status_history_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "remittance_orders"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_events": {
                  Row: {
                    "event_id": string,"event_type": string,"id": number,"order_id": string | null,"provider": string,"received_at": string,"result": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "event_id": string,"event_type": string,"id"?: never,"order_id"?: string | null,"provider": string,"received_at"?: string,"result"?: string | null
                  }
                  Update: {
                    "event_id"?: string,"event_type"?: string,"id"?: never,"order_id"?: string | null,"provider"?: string,"received_at"?: string,"result"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_events_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "order_profitability"
      referencedColumns: ["order_id"]
    },{
      foreignKeyName: "payment_events_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "remittance_orders"
      referencedColumns: ["id"]
    }
                  ]
                },"payment_proofs": {
                  Row: {
                    "created_at": string,"id": string,"mime_type": string,"order_id": string,"original_filename": string,"review_notes": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"sha256": string,"size_bytes": number,"status": Database["public"]['Enums']["proof_status"],"storage_bucket": string,"storage_path": string,"uploaded_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"mime_type": string,"order_id": string,"original_filename": string,"review_notes"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"sha256": string,"size_bytes": number,"status"?: Database["public"]['Enums']["proof_status"],"storage_bucket"?: string,"storage_path": string,"uploaded_by": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"mime_type"?: string,"order_id"?: string,"original_filename"?: string,"review_notes"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"sha256"?: string,"size_bytes"?: number,"status"?: Database["public"]['Enums']["proof_status"],"storage_bucket"?: string,"storage_path"?: string,"uploaded_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payment_proofs_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "order_profitability"
      referencedColumns: ["order_id"]
    },{
      foreignKeyName: "payment_proofs_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "remittance_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_proofs_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payment_proofs_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"payout_proofs": {
                  Row: {
                    "bank_reference": string | null,"created_at": string,"id": string,"mime_type": string,"order_id": string,"original_filename": string,"paid_at": string,"paid_from_bank_account_id": string | null,"sha256": string,"size_bytes": number,"storage_bucket": string,"storage_path": string,"uploaded_by": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bank_reference"?: string | null,"created_at"?: string,"id"?: string,"mime_type": string,"order_id": string,"original_filename": string,"paid_at": string,"paid_from_bank_account_id"?: string | null,"sha256": string,"size_bytes": number,"storage_bucket"?: string,"storage_path": string,"uploaded_by": string
                  }
                  Update: {
                    "bank_reference"?: string | null,"created_at"?: string,"id"?: string,"mime_type"?: string,"order_id"?: string,"original_filename"?: string,"paid_at"?: string,"paid_from_bank_account_id"?: string | null,"sha256"?: string,"size_bytes"?: number,"storage_bucket"?: string,"storage_path"?: string,"uploaded_by"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "payout_proofs_bank_account_fk"
      columns: ["paid_from_bank_account_id"]
isOneToOne: false
      referencedRelation: "bank_account_balances"
      referencedColumns: ["bank_account_id"]
    },{
      foreignKeyName: "payout_proofs_bank_account_fk"
      columns: ["paid_from_bank_account_id"]
isOneToOne: false
      referencedRelation: "bank_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payout_proofs_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "order_profitability"
      referencedColumns: ["order_id"]
    },{
      foreignKeyName: "payout_proofs_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "remittance_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "payout_proofs_uploaded_by_fkey"
      columns: ["uploaded_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_settings": {
                  Row: {
                    "description": string | null,"key": string,"updated_at": string,"updated_by": string | null,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "description"?: string | null,"key": string,"updated_at"?: string,"updated_by"?: string | null,"value": NonNullable<Json>
                  }
                  Update: {
                    "description"?: string | null,"key"?: string,"updated_at"?: string,"updated_by"?: string | null,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"public_rate_publication_views": {
                  Row: {
                    "id": number,"ip_hash": string | null,"publication_id": string,"referrer": string | null,"user_agent": string | null,"viewed_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id"?: never,"ip_hash"?: string | null,"publication_id": string,"referrer"?: string | null,"user_agent"?: string | null,"viewed_at"?: string
                  }
                  Update: {
                    "id"?: never,"ip_hash"?: string | null,"publication_id"?: string,"referrer"?: string | null,"user_agent"?: string | null,"viewed_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "public_rate_publication_views_publication_id_fkey"
      columns: ["publication_id"]
isOneToOne: false
      referencedRelation: "public_rate_publications"
      referencedColumns: ["id"]
    }
                  ]
                },"public_rate_publications": {
                  Row: {
                    "approved_at": string | null,"approved_by": string | null,"content": NonNullable<Json>,"created_at": string,"created_by": string,"disabled_at": string | null,"disabled_by": string | null,"disabled_reason": string | null,"expires_at": string | null,"id": string,"slug": string,"status": Database["public"]['Enums']["publication_status"],"title": string,"view_count": number
                  }
                  ComputedFields: never
                  Insert: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"content": NonNullable<Json>,"created_at"?: string,"created_by": string,"disabled_at"?: string | null,"disabled_by"?: string | null,"disabled_reason"?: string | null,"expires_at"?: string | null,"id"?: string,"slug"?: string,"status"?: Database["public"]['Enums']["publication_status"],"title": string,"view_count"?: number
                  }
                  Update: {
                    "approved_at"?: string | null,"approved_by"?: string | null,"content"?: NonNullable<Json>,"created_at"?: string,"created_by"?: string,"disabled_at"?: string | null,"disabled_by"?: string | null,"disabled_reason"?: string | null,"expires_at"?: string | null,"id"?: string,"slug"?: string,"status"?: Database["public"]['Enums']["publication_status"],"title"?: string,"view_count"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "public_rate_publications_approved_by_fkey"
      columns: ["approved_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "public_rate_publications_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "public_rate_publications_disabled_by_fkey"
      columns: ["disabled_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"quotes": {
                  Row: {
                    "accepted_at": string | null,"commercial_rate_id": string,"created_at": string,"expires_at": string,"fee_amount": number,"fee_id": string,"id": string,"idempotency_key": string | null,"margin_percent": number,"net_amount": number,"payout_currency": Database["public"]['Enums']["currency_code"],"rate_applied": number,"receive_amount": number,"reference": string,"reference_rate": number | null,"send_amount": number,"source_currency": Database["public"]['Enums']["source_currency"],"status": Database["public"]['Enums']["quote_status"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "accepted_at"?: string | null,"commercial_rate_id": string,"created_at"?: string,"expires_at": string,"fee_amount": number,"fee_id": string,"id"?: string,"idempotency_key"?: string | null,"margin_percent": number,"net_amount": number,"payout_currency"?: Database["public"]['Enums']["currency_code"],"rate_applied": number,"receive_amount": number,"reference"?: string,"reference_rate"?: number | null,"send_amount": number,"source_currency": Database["public"]['Enums']["source_currency"],"status"?: Database["public"]['Enums']["quote_status"],"user_id": string
                  }
                  Update: {
                    "accepted_at"?: string | null,"commercial_rate_id"?: string,"created_at"?: string,"expires_at"?: string,"fee_amount"?: number,"fee_id"?: string,"id"?: string,"idempotency_key"?: string | null,"margin_percent"?: number,"net_amount"?: number,"payout_currency"?: Database["public"]['Enums']["currency_code"],"rate_applied"?: number,"receive_amount"?: number,"reference"?: string,"reference_rate"?: number | null,"send_amount"?: number,"source_currency"?: Database["public"]['Enums']["source_currency"],"status"?: Database["public"]['Enums']["quote_status"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "quotes_commercial_rate_id_fkey"
      columns: ["commercial_rate_id"]
isOneToOne: false
      referencedRelation: "commercial_rates"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotes_fee_id_fkey"
      columns: ["fee_id"]
isOneToOne: false
      referencedRelation: "fees"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "quotes_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"remittance_orders": {
                  Row: {
                    "beneficiary_account_id": string,"beneficiary_id": string,"beneficiary_paid_at": string | null,"beneficiary_snapshot": NonNullable<Json>,"cancel_reason": string | null,"cancelled_at": string | null,"cancelled_by": string | null,"completed_at": string | null,"completed_by": string | null,"created_at": string,"fee_amount": number,"funds_confirmed_at": string | null,"funds_confirmed_by": string | null,"id": string,"net_amount": number,"payment_due_at": string,"payment_instructions": Json | null,"payment_method": string,"payout_approved_at": string | null,"payout_approved_by": string | null,"payout_currency": Database["public"]['Enums']["currency_code"],"payout_sent_at": string | null,"payout_sent_by": string | null,"quote_id": string,"rate_applied": number,"receive_amount": number,"reference": string,"review_reason": string | null,"row_version": number,"send_amount": number,"source_currency": Database["public"]['Enums']["source_currency"],"status": Database["public"]['Enums']["order_status"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "beneficiary_account_id": string,"beneficiary_id": string,"beneficiary_paid_at"?: string | null,"beneficiary_snapshot": NonNullable<Json>,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"fee_amount": number,"funds_confirmed_at"?: string | null,"funds_confirmed_by"?: string | null,"id"?: string,"net_amount": number,"payment_due_at": string,"payment_instructions"?: Json | null,"payment_method"?: string,"payout_approved_at"?: string | null,"payout_approved_by"?: string | null,"payout_currency"?: Database["public"]['Enums']["currency_code"],"payout_sent_at"?: string | null,"payout_sent_by"?: string | null,"quote_id": string,"rate_applied": number,"receive_amount": number,"reference"?: string,"review_reason"?: string | null,"row_version"?: number,"send_amount": number,"source_currency": Database["public"]['Enums']["source_currency"],"status"?: Database["public"]['Enums']["order_status"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "beneficiary_account_id"?: string,"beneficiary_id"?: string,"beneficiary_paid_at"?: string | null,"beneficiary_snapshot"?: NonNullable<Json>,"cancel_reason"?: string | null,"cancelled_at"?: string | null,"cancelled_by"?: string | null,"completed_at"?: string | null,"completed_by"?: string | null,"created_at"?: string,"fee_amount"?: number,"funds_confirmed_at"?: string | null,"funds_confirmed_by"?: string | null,"id"?: string,"net_amount"?: number,"payment_due_at"?: string,"payment_instructions"?: Json | null,"payment_method"?: string,"payout_approved_at"?: string | null,"payout_approved_by"?: string | null,"payout_currency"?: Database["public"]['Enums']["currency_code"],"payout_sent_at"?: string | null,"payout_sent_by"?: string | null,"quote_id"?: string,"rate_applied"?: number,"receive_amount"?: number,"reference"?: string,"review_reason"?: string | null,"row_version"?: number,"send_amount"?: number,"source_currency"?: Database["public"]['Enums']["source_currency"],"status"?: Database["public"]['Enums']["order_status"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "remittance_orders_beneficiary_account_id_fkey"
      columns: ["beneficiary_account_id"]
isOneToOne: false
      referencedRelation: "beneficiary_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "remittance_orders_beneficiary_id_fkey"
      columns: ["beneficiary_id"]
isOneToOne: false
      referencedRelation: "beneficiaries"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "remittance_orders_cancelled_by_fkey"
      columns: ["cancelled_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "remittance_orders_completed_by_fkey"
      columns: ["completed_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "remittance_orders_funds_confirmed_by_fkey"
      columns: ["funds_confirmed_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "remittance_orders_payout_approved_by_fkey"
      columns: ["payout_approved_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "remittance_orders_payout_sent_by_fkey"
      columns: ["payout_sent_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "remittance_orders_quote_id_fkey"
      columns: ["quote_id"]
isOneToOne: true
      referencedRelation: "quotes"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "remittance_orders_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"risk_alerts": {
                  Row: {
                    "created_at": string,"dedupe_key": string,"details": NonNullable<Json>,"id": string,"incident_id": string | null,"order_id": string | null,"reference": string,"review_note": string | null,"reviewed_at": string | null,"reviewed_by": string | null,"rule": string,"severity": Database["public"]['Enums']["risk_severity"],"status": Database["public"]['Enums']["risk_status"],"summary": string,"user_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"dedupe_key": string,"details"?: NonNullable<Json>,"id"?: string,"incident_id"?: string | null,"order_id"?: string | null,"reference"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"rule": string,"severity": Database["public"]['Enums']["risk_severity"],"status"?: Database["public"]['Enums']["risk_status"],"summary": string,"user_id"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"dedupe_key"?: string,"details"?: NonNullable<Json>,"id"?: string,"incident_id"?: string | null,"order_id"?: string | null,"reference"?: string,"review_note"?: string | null,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"rule"?: string,"severity"?: Database["public"]['Enums']["risk_severity"],"status"?: Database["public"]['Enums']["risk_status"],"summary"?: string,"user_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "risk_alerts_incident_id_fkey"
      columns: ["incident_id"]
isOneToOne: false
      referencedRelation: "incidents"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "risk_alerts_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "order_profitability"
      referencedColumns: ["order_id"]
    },{
      foreignKeyName: "risk_alerts_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "remittance_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "risk_alerts_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "risk_alerts_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"staff_role_assignments": {
                  Row: {
                    "granted_at": string,"granted_by": string | null,"id": string,"revoked_at": string | null,"revoked_by": string | null,"role_id": number,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "granted_at"?: string,"granted_by"?: string | null,"id"?: string,"revoked_at"?: string | null,"revoked_by"?: string | null,"role_id": number,"user_id": string
                  }
                  Update: {
                    "granted_at"?: string,"granted_by"?: string | null,"id"?: string,"revoked_at"?: string | null,"revoked_by"?: string | null,"role_id"?: number,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "staff_role_assignments_granted_by_fkey"
      columns: ["granted_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_role_assignments_revoked_by_fkey"
      columns: ["revoked_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_role_assignments_role_id_fkey"
      columns: ["role_id"]
isOneToOne: false
      referencedRelation: "admin_roles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "staff_role_assignments_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"treasury_movements": {
                  Row: {
                    "amount": number,"bank_account_id": string,"created_at": string,"currency": Database["public"]['Enums']["currency_code"],"description": string,"direction": Database["public"]['Enums']["movement_direction"],"external_reference": string | null,"id": string,"kind": Database["public"]['Enums']["movement_kind"],"negative_override_by": string | null,"negative_override_note": string | null,"occurred_at": string,"order_id": string | null,"recorded_by": string | null,"reservation_id": string | null,"reversal_of_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"bank_account_id": string,"created_at"?: string,"currency": Database["public"]['Enums']["currency_code"],"description": string,"direction": Database["public"]['Enums']["movement_direction"],"external_reference"?: string | null,"id"?: string,"kind": Database["public"]['Enums']["movement_kind"],"negative_override_by"?: string | null,"negative_override_note"?: string | null,"occurred_at"?: string,"order_id"?: string | null,"recorded_by"?: string | null,"reservation_id"?: string | null,"reversal_of_id"?: string | null
                  }
                  Update: {
                    "amount"?: number,"bank_account_id"?: string,"created_at"?: string,"currency"?: Database["public"]['Enums']["currency_code"],"description"?: string,"direction"?: Database["public"]['Enums']["movement_direction"],"external_reference"?: string | null,"id"?: string,"kind"?: Database["public"]['Enums']["movement_kind"],"negative_override_by"?: string | null,"negative_override_note"?: string | null,"occurred_at"?: string,"order_id"?: string | null,"recorded_by"?: string | null,"reservation_id"?: string | null,"reversal_of_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "treasury_movements_bank_account_id_fkey"
      columns: ["bank_account_id"]
isOneToOne: false
      referencedRelation: "bank_account_balances"
      referencedColumns: ["bank_account_id"]
    },{
      foreignKeyName: "treasury_movements_bank_account_id_fkey"
      columns: ["bank_account_id"]
isOneToOne: false
      referencedRelation: "bank_accounts"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "treasury_movements_negative_override_by_fkey"
      columns: ["negative_override_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "treasury_movements_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "order_profitability"
      referencedColumns: ["order_id"]
    },{
      foreignKeyName: "treasury_movements_order_id_fkey"
      columns: ["order_id"]
isOneToOne: false
      referencedRelation: "remittance_orders"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "treasury_movements_recorded_by_fkey"
      columns: ["recorded_by"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "treasury_movements_reservation_id_fkey"
      columns: ["reservation_id"]
isOneToOne: false
      referencedRelation: "liquidity_reservations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "treasury_movements_reversal_of_id_fkey"
      columns: ["reversal_of_id"]
isOneToOne: false
      referencedRelation: "treasury_movements"
      referencedColumns: ["id"]
    }
                  ]
                },"user_profiles": {
                  Row: {
                    "address_line1": string | null,"address_line2": string | null,"city": string | null,"country_of_residence": string | null,"created_at": string,"date_of_birth": string | null,"document_country": string | null,"document_last4": string | null,"document_number_enc": string | null,"document_number_hash": string | null,"document_type": string | null,"first_name": string,"last_name": string,"phone": string | null,"postal_code": string | null,"preferred_locale": string,"privacy_accepted_at": string | null,"region": string | null,"terms_accepted_at": string | null,"terms_version": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"city"?: string | null,"country_of_residence"?: string | null,"created_at"?: string,"date_of_birth"?: string | null,"document_country"?: string | null,"document_last4"?: string | null,"document_number_enc"?: string | null,"document_number_hash"?: string | null,"document_type"?: string | null,"first_name": string,"last_name": string,"phone"?: string | null,"postal_code"?: string | null,"preferred_locale"?: string,"privacy_accepted_at"?: string | null,"region"?: string | null,"terms_accepted_at"?: string | null,"terms_version"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "address_line1"?: string | null,"address_line2"?: string | null,"city"?: string | null,"country_of_residence"?: string | null,"created_at"?: string,"date_of_birth"?: string | null,"document_country"?: string | null,"document_last4"?: string | null,"document_number_enc"?: string | null,"document_number_hash"?: string | null,"document_type"?: string | null,"first_name"?: string,"last_name"?: string,"phone"?: string | null,"postal_code"?: string | null,"preferred_locale"?: string,"privacy_accepted_at"?: string | null,"region"?: string | null,"terms_accepted_at"?: string | null,"terms_version"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "user_profiles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"users": {
                  Row: {
                    "account_type": Database["public"]['Enums']["account_type"],"created_at": string,"email": string,"express_started_at": string | null,"id": string,"is_express": boolean,"kyc_status": Database["public"]['Enums']["kyc_status"],"kyc_valid_until": string | null,"last_login_at": string | null,"status": Database["public"]['Enums']["account_status"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "account_type"?: Database["public"]['Enums']["account_type"],"created_at"?: string,"email": string,"express_started_at"?: string | null,"id": string,"is_express"?: boolean,"kyc_status"?: Database["public"]['Enums']["kyc_status"],"kyc_valid_until"?: string | null,"last_login_at"?: string | null,"status"?: Database["public"]['Enums']["account_status"],"updated_at"?: string
                  }
                  Update: {
                    "account_type"?: Database["public"]['Enums']["account_type"],"created_at"?: string,"email"?: string,"express_started_at"?: string | null,"id"?: string,"is_express"?: boolean,"kyc_status"?: Database["public"]['Enums']["kyc_status"],"kyc_valid_until"?: string | null,"last_login_at"?: string | null,"status"?: Database["public"]['Enums']["account_status"],"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"ve_banks": {
                  Row: {
                    "code": string,"is_active": boolean,"name": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code": string,"is_active"?: boolean,"name": string
                  }
                  Update: {
                    "code"?: string,"is_active"?: boolean,"name"?: string
                  }
                  Relationships: [
                    
                  ]
                }
          }
          Views: {
            "bank_account_balances": {
                  Row: {
                    "available": number | null,"bank_account_id": string,"bank_name": string,"country": string,"currency": Database["public"]['Enums']["currency_code"],"current_balance": number | null,"is_active": boolean,"name": string,"opening_balance": number,"purpose": string,"reserved": number | null,"total_in": number | null,"total_out": number | null
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"ledger_account_balances": {
                  Row: {
                    "balance": number | null,"code": string,"currency": Database["public"]['Enums']["currency_code"],"name": string,"total_credit": number | null,"total_debit": number | null,"type": string
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                },"order_profitability": {
                  Row: {
                    "bank_costs": number | null,"created_at": string,"fee_amount": number | null,"fx_margin_amount": number | null,"net_profit": number | null,"order_id": string,"payment_method": string,"payout_currency": Database["public"]['Enums']["currency_code"],"receive_amount": number,"recognized_at": string,"reference": string,"send_amount": number,"source_currency": Database["public"]['Enums']["source_currency"],"status": Database["public"]['Enums']["order_status"]
                  }
                  ComputedFields: never
                  Relationships: [
                    
                  ]
                }
          }
          Functions: {
            "admin_activate_rate":
{ Args: { "p_acknowledge_deviation"?: boolean,"p_rate_id": string }; Returns: undefined
                           },
"admin_assign_role":
{ Args: { "p_role_code": string,"p_user_id": string }; Returns: string
                           },
"admin_create_bank_account":
{ Args: { "p_account_masked": string,"p_bank_name": string,"p_country": string,"p_currency": Database["public"]['Enums']["currency_code"],"p_holder_name": string,"p_name": string,"p_opening_balance": number,"p_public_details"?: Json,"p_purpose": string,"p_show_in_instructions"?: boolean }; Returns: string
                           },
"admin_create_card_account":
{ Args: { "p_currency": Database["public"]['Enums']["source_currency"],"p_name": string,"p_opening_balance": number }; Returns: string
                           },
"admin_create_crypto_wallet":
{ Args: { "p_address_masked": string,"p_name": string,"p_network": string,"p_opening_balance": number }; Returns: string
                           },
"admin_create_fee":
{ Args: { "p_currency": Database["public"]['Enums']["source_currency"],"p_fixed_amount": number,"p_max_fee": number,"p_max_send_amount": number,"p_min_fee": number,"p_min_send_amount": number,"p_name": string,"p_payout_currency"?: Database["public"]['Enums']["currency_code"],"p_percent": number }; Returns: string
                           },
"admin_create_publication":
{ Args: { "p_include_commercial": boolean,"p_indicator_codes": (string)[],"p_note": string,"p_title": string,"p_valid_hours": number }; Returns: string
                           },
"admin_create_rate":
{ Args: { "p_currency": Database["public"]['Enums']["source_currency"],"p_fee_id": string,"p_margin_percent": number,"p_notes": string,"p_payout_currency"?: Database["public"]['Enums']["currency_code"],"p_rate": number,"p_reference_rate": number,"p_reference_source_code": string }; Returns: string
                           },
"admin_dashboard_series":
{ Args: { "p_bucket": string,"p_periods": number }; Returns: {
              "bucket": string,"completed": number,"fee_eur": number,"fee_usd": number,"margin_eur": number,"margin_usd": number,"orders": number,"volume_eur": number,"volume_usd": number,"volume_ves": number
            }[]
                           },
"admin_deactivate_rate":
{ Args: { "p_rate_id": string,"p_reason": string }; Returns: undefined
                           },
"admin_fx_overview":
{ Args: Record<PropertyKey, never>; Returns: {
              "base_currency": Database["public"]['Enums']["currency_code"],"change_percent": number,"code": string,"docs_url": string,"fetch_method": Database["public"]['Enums']["fx_fetch_method"],"is_enabled": boolean,"is_stale": boolean,"kind": string,"last_attempt_at": string,"last_error": string,"last_observed_at": string,"last_value": number,"name": string,"notes": string,"previous_value": number,"quote_currency": Database["public"]['Enums']["currency_code"],"refresh_interval_minutes": number,"reliability_score": number,"stale_after_minutes": number,"status": Database["public"]['Enums']["fx_source_status"],"terms_verified": boolean
            }[]
                           },
"admin_generate_daily_report":
{ Args: { "p_date": string }; Returns: string
                           },
"admin_ledger_check":
{ Args: Record<PropertyKey, never>; Returns: {
              "currency": Database["public"]['Enums']["currency_code"],"difference": number,"ledger_balance": number,"treasury_balance": number
            }[]
                           },
"admin_log_client_view":
{ Args: { "p_reason"?: string,"p_user_id": string }; Returns: boolean
                           },
"admin_open_incident":
{ Args: { "p_category": string,"p_description": string,"p_order_id": string,"p_severity": Database["public"]['Enums']["incident_severity"],"p_title": string }; Returns: string
                           },
"admin_payout_details":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"admin_record_fx_observation":
{ Args: { "p_acknowledge_jump"?: boolean,"p_note": string,"p_observed_at": string,"p_source_code": string,"p_value": number }; Returns: number
                           },
"admin_record_liquidity_purchase":
{ Args: { "p_amount_in": number,"p_amount_out": number,"p_description": string,"p_external_reference"?: string,"p_from_account": string,"p_occurred_at"?: string,"p_to_account": string }; Returns: string
                           },
"admin_record_movement":
{ Args: { "p_account_id": string,"p_amount": number,"p_description": string,"p_direction": Database["public"]['Enums']["movement_direction"],"p_external_reference"?: string,"p_kind": Database["public"]['Enums']["movement_kind"],"p_occurred_at"?: string,"p_order_id"?: string,"p_override_note"?: string }; Returns: string
                           },
"admin_record_reconciliation":
{ Args: { "p_account_id": string,"p_note"?: string,"p_statement_balance": number,"p_statement_date": string }; Returns: {
              "bank_account_id": string,
"computed_balance": number,
"created_at": string,
"difference": number,
"id": string,
"note": string | null,
"recorded_by": string | null,
"statement_balance": number,
"statement_date": string,
"status": string
            }
                          SetofOptions: {
        from: "*"
        to: "bank_reconciliations"
        isOneToOne: true
        isSetofReturn: false
      } },
"admin_record_transfer":
{ Args: { "p_amount": number,"p_description": string,"p_external_reference"?: string,"p_from_account": string,"p_occurred_at"?: string,"p_to_account": string }; Returns: string
                           },
"admin_register_payout":
{ Args: { "p_bank_reference": string,"p_expected_version": number,"p_filename": string,"p_mime": string,"p_order_id": string,"p_paid_at": string,"p_path": string,"p_sha256": string,"p_size": number }; Returns: undefined
                           },
"admin_request_report_send":
{ Args: { "p_id": string }; Returns: (string)[]
                           },
"admin_reverse_movement":
{ Args: { "p_movement_id": string,"p_reason": string }; Returns: string
                           },
"admin_review_identity":
{ Args: { "p_decision": string,"p_reason": string,"p_verification_id": string }; Returns: undefined
                           },
"admin_review_risk_alert":
{ Args: { "p_decision": Database["public"]['Enums']["risk_status"],"p_id": string,"p_note": string,"p_open_incident"?: boolean }; Returns: string
                           },
"admin_revoke_role":
{ Args: { "p_role_code": string,"p_user_id": string }; Returns: undefined
                           },
"admin_schedule_rate":
{ Args: { "p_acknowledge_deviation"?: boolean,"p_at": string,"p_rate_id": string }; Returns: undefined
                           },
"admin_set_bank_account_active":
{ Args: { "p_active": boolean,"p_id": string }; Returns: undefined
                           },
"admin_set_publication_status":
{ Args: { "p_action": string,"p_id": string,"p_reason"?: string }; Returns: undefined
                           },
"admin_set_rate_proposal":
{ Args: { "p_currency": string,"p_margin": number,"p_source_code": string }; Returns: undefined
                           },
"admin_set_report_recipients":
{ Args: { "p_emails": (string)[] }; Returns: undefined
                           },
"admin_transition_order":
{ Args: { "p_expected_version": number,"p_order_id": string,"p_reason": string,"p_to": Database["public"]['Enums']["order_status"] }; Returns: number
                           },
"admin_update_fx_source":
{ Args: { "p_code": string,"p_is_enabled": boolean,"p_notes": string,"p_refresh_minutes": number,"p_reliability": number,"p_stale_minutes": number,"p_terms_verified": boolean }; Returns: undefined
                           },
"admin_update_incident":
{ Args: { "p_assign_to"?: string,"p_id": string,"p_note": string,"p_status": Database["public"]['Enums']["incident_status"] }; Returns: undefined
                           },
"cancel_my_order":
{ Args: { "p_order_id": string,"p_reason": string }; Returns: undefined
                           },
"cancel_my_quote":
{ Args: { "p_quote_id": string }; Returns: undefined
                           },
"change_beneficiary_account":
{ Args: { "p_account_last4": string,"p_account_number_enc": string,"p_account_number_hash": string,"p_account_type": Database["public"]['Enums']["ve_account_type"],"p_bank_code": string,"p_beneficiary_id": string,"p_confirmed": boolean,"p_crypto_network"?: string,"p_pago_movil_phone": string,"p_payout_method": string,"p_wallet_address_enc"?: string,"p_wallet_address_hash"?: string,"p_wallet_address_hint"?: string }; Returns: string
                           },
"create_beneficiary":
{ Args: { "p_account_last4": string,"p_account_number_enc": string,"p_account_number_hash": string,"p_account_type": Database["public"]['Enums']["ve_account_type"],"p_alias": string,"p_bank_code": string,"p_crypto_network"?: string,"p_document_last4": string,"p_document_number_enc": string,"p_document_number_hash": string,"p_document_type": string,"p_first_name": string,"p_last_name": string,"p_pago_movil_phone": string,"p_payout_method": string,"p_wallet_address_enc"?: string,"p_wallet_address_hash"?: string,"p_wallet_address_hint"?: string }; Returns: string
                           },
"create_order_from_quote":
{ Args: { "p_beneficiary_id": string,"p_payment_method"?: string,"p_quote_id": string }; Returns: string
                           },
"create_quote":
{ Args: { "p_currency": Database["public"]['Enums']["source_currency"],"p_idempotency_key": string,"p_payout_currency"?: Database["public"]['Enums']["currency_code"],"p_send_amount": number }; Returns: Database["public"]['CompositeTypes']["client_quote"]
                          SetofOptions: {
        from: "*"
        to: "client_quote"
        isOneToOne: true
        isSetofReturn: false
      } },
"mark_my_notifications_read":
{ Args: { "p_id"?: string }; Returns: number
                           },
"my_access":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"my_express_status":
{ Args: Record<PropertyKey, never>; Returns: {
              "amount_max": number,"amount_used": number,"beneficiaries_max": number,"beneficiaries_used": number,"is_express": boolean,"kyc_valid_until": string,"orders_max": number,"orders_used": number,"quarter_start": string
            }[]
                           },
"prepare_card_payment":
{ Args: { "p_order_id": string }; Returns: Json
                           },
"run_activate_due_rates":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"run_expire_publications":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"run_expire_quotes":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"run_expire_unpaid_orders":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"run_fx_mark_stale":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"run_rate_limit_cleanup":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"server_time":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"set_beneficiary_archived":
{ Args: { "p_archived": boolean,"p_beneficiary_id": string }; Returns: undefined
                           },
"submit_identity_verification":
{ Args: { "p_files": Json }; Returns: string
                           },
"submit_payment_proof":
{ Args: { "p_filename": string,"p_mime": string,"p_order_id": string,"p_path": string,"p_sha256": string,"p_size": number }; Returns: string
                           },
"system_card_checkout_completed":
{ Args: { "p_amount": number,"p_currency": string,"p_event_id": string,"p_fee": number,"p_fee_currency": string,"p_livemode": boolean,"p_payment_intent": string,"p_payment_status": string,"p_session_id": string }; Returns: string
                           },
"system_card_dispute":
{ Args: { "p_amount": number,"p_currency": string,"p_event_id": string,"p_livemode": boolean,"p_payment_intent": string,"p_reason": string }; Returns: string
                           },
"system_card_fingerprint":
{ Args: { "p_brand": string,"p_fingerprint": string,"p_last4": string,"p_session_id": string }; Returns: string
                           },
"system_card_refunded":
{ Args: { "p_amount_refunded": number,"p_event_id": string,"p_fully_refunded": boolean,"p_livemode": boolean,"p_payment_intent": string }; Returns: string
                           },
"system_card_session_closed":
{ Args: { "p_event_id": string,"p_event_type": string,"p_livemode": boolean,"p_session_id": string }; Returns: string
                           },
"system_complete_express_registration":
{ Args: { "p_user_id": string }; Returns: undefined
                           },
"system_daily_report_due":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"system_fx_due_sources":
{ Args: Record<PropertyKey, never>; Returns: {
              "adapter_key": string,"code": string
            }[]
                           },
"system_generate_daily_report":
{ Args: { "p_date": string }; Returns: string
                           },
"system_mark_kyc_file_deleted":
{ Args: { "p_path": string,"p_verification_id": string }; Returns: boolean
                           },
"system_mark_report_failed":
{ Args: { "p_error": string,"p_id": string,"p_keep_status"?: boolean }; Returns: undefined
                           },
"system_mark_report_sent":
{ Args: { "p_id": string,"p_recipients": (string)[] }; Returns: undefined
                           },
"system_rate_limit":
{ Args: { "p_key_hash": string,"p_limit": number,"p_scope": string,"p_window_seconds": number }; Returns: {
              "allowed": boolean,"remaining": number,"retry_after_seconds": number
            }[]
                           },
"system_record_fx_fetch":
{ Args: { "p_error": string,"p_observed_at": string,"p_ok": boolean,"p_raw": Json,"p_source_code": string,"p_valid_from": string,"p_value": number }; Returns: number
                           },
"system_register_card_session":
{ Args: { "p_amount": number,"p_currency": string,"p_expires_at": string,"p_livemode": boolean,"p_order_id": string,"p_session_id": string,"p_user_id": string }; Returns: string
                           },
"system_register_device":
{ Args: { "p_device_hash": string,"p_user_id": string }; Returns: undefined
                           },
"system_set_report_pdf":
{ Args: { "p_id": string,"p_path": string }; Returns: undefined
                           },
"system_view_publication":
{ Args: { "p_ip_hash": string,"p_referrer": string,"p_slug": string,"p_user_agent": string }; Returns: Json
                           },
"update_beneficiary_alias":
{ Args: { "p_alias": string,"p_beneficiary_id": string }; Returns: undefined
                           },
"update_my_identity_document":
{ Args: { "p_date_of_birth": string,"p_document_country": string,"p_document_last4": string,"p_document_number_enc": string,"p_document_number_hash": string,"p_document_type": string }; Returns: boolean
                           },
"update_my_profile":
{ Args: { "p_address_line1": string,"p_address_line2": string,"p_city": string,"p_country_of_residence": string,"p_first_name": string,"p_last_name": string,"p_phone": string,"p_postal_code": string,"p_preferred_locale": string,"p_region": string }; Returns: undefined
                           }
          }
          Enums: {
            "account_status": "active"|"suspended"|"closed","account_type": "client"|"staff","commercial_rate_status": "draft"|"scheduled"|"active"|"inactive"|"superseded","currency_code": "EUR"|"USD"|"VES"|"USDT"|"CAD","fx_fetch_method": "official_api"|"documented_api"|"manual"|"licensed_feed","fx_source_status": "available"|"stale"|"disconnected"|"error"|"manual","incident_severity": "low"|"medium"|"high"|"critical","incident_status": "open"|"investigating"|"resolved"|"closed","kyc_status": "not_started"|"pending"|"in_review"|"approved"|"rejected"|"expired","ledger_side": "debit"|"credit","movement_direction": "in"|"out","movement_kind": "opening_balance"|"client_funds_in"|"payout_out"|"refund_out"|"bank_fee"|"liquidity_purchase"|"liquidity_sale"|"internal_transfer"|"adjustment"|"reversal","notification_channel": "in_app"|"email"|"whatsapp"|"sms","order_status": "quote_accepted"|"pending_payment"|"proof_uploaded"|"payment_under_review"|"funds_confirmed"|"pending_payout"|"payout_sent"|"beneficiary_paid"|"completed"|"payment_expired"|"payment_not_found"|"payment_rejected"|"cancelled"|"under_review"|"refund_pending"|"refunded","proof_status": "uploaded"|"accepted"|"rejected","publication_status": "draft"|"approved"|"active"|"disabled"|"expired","quote_status": "issued"|"accepted"|"expired"|"cancelled","report_status": "pending"|"generated"|"failed"|"sent","reservation_status": "active"|"consumed"|"released","risk_severity": "low"|"medium"|"high","risk_status": "open"|"dismissed"|"confirmed","source_currency": "EUR"|"USD"|"CAD","ve_account_type": "corriente"|"ahorro"|"pago_movil"
          }
          CompositeTypes: {
            "client_quote": {
                        "id": string | null,"reference": string | null,"source_currency": Database["public"]['Enums']["source_currency"] | null,"send_amount": number | null,"fee_amount": number | null,"net_amount": number | null,"rate_applied": number | null,"receive_amount": number | null,"status": Database["public"]['Enums']["quote_status"] | null,"created_at": string | null,"expires_at": string | null,"payout_currency": Database["public"]['Enums']["currency_code"] | null
                      }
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
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "account_status": ["active", "suspended", "closed"],"account_type": ["client", "staff"],"commercial_rate_status": ["draft", "scheduled", "active", "inactive", "superseded"],"currency_code": ["EUR", "USD", "VES", "USDT", "CAD"],"fx_fetch_method": ["official_api", "documented_api", "manual", "licensed_feed"],"fx_source_status": ["available", "stale", "disconnected", "error", "manual"],"incident_severity": ["low", "medium", "high", "critical"],"incident_status": ["open", "investigating", "resolved", "closed"],"kyc_status": ["not_started", "pending", "in_review", "approved", "rejected", "expired"],"ledger_side": ["debit", "credit"],"movement_direction": ["in", "out"],"movement_kind": ["opening_balance", "client_funds_in", "payout_out", "refund_out", "bank_fee", "liquidity_purchase", "liquidity_sale", "internal_transfer", "adjustment", "reversal"],"notification_channel": ["in_app", "email", "whatsapp", "sms"],"order_status": ["quote_accepted", "pending_payment", "proof_uploaded", "payment_under_review", "funds_confirmed", "pending_payout", "payout_sent", "beneficiary_paid", "completed", "payment_expired", "payment_not_found", "payment_rejected", "cancelled", "under_review", "refund_pending", "refunded"],"proof_status": ["uploaded", "accepted", "rejected"],"publication_status": ["draft", "approved", "active", "disabled", "expired"],"quote_status": ["issued", "accepted", "expired", "cancelled"],"report_status": ["pending", "generated", "failed", "sent"],"reservation_status": ["active", "consumed", "released"],"risk_severity": ["low", "medium", "high"],"risk_status": ["open", "dismissed", "confirmed"],"source_currency": ["EUR", "USD", "CAD"],"ve_account_type": ["corriente", "ahorro", "pago_movil"]
          }
        }
} as const
