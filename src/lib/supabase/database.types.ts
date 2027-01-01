export type ProfileRole = "merchant" | "customer" | "admin";

export type PaymentRequestStatus =
  | "created"
  | "submitted"
  | "pending_review"
  | "verified"
  | "manually_confirmed"
  | "rejected"
  | "expired"
  | "cancelled";

export type PaymentSubmissionStatus =
  "submitted" | "pending_review" | "verified" | "manually_confirmed" | "rejected";

export type TransactionType = "income" | "expense";

export type TransactionSource = "manual" | "receipt" | "payment_provider";

export type ReceiptExtractionStatus =
  "not_started" | "processing" | "needs_review" | "confirmed" | "failed";

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          display_name: string | null;
          role: ProfileRole;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          display_name?: string | null;
          role?: ProfileRole;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          display_name?: string | null;
          updated_at?: string;
        };
        Relationships: [];
      };
      merchants: {
        Row: {
          id: string;
          owner_user_id: string;
          display_name: string;
          business_type: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          owner_user_id: string;
          display_name: string;
          business_type?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          display_name?: string;
          business_type?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "merchants_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: true;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_requests: {
        Row: {
          id: string;
          merchant_id: string;
          public_code: string;
          description: string;
          amount_minor: number;
          currency: string;
          status: PaymentRequestStatus;
          expires_at: string | null;
          created_by: string;
          created_at: string;
          updated_at: string;
        };
        // Matches column-level INSERT grant in 0004_financial_rls_and_workflows.sql.
        // id, public_code, status, and timestamps are DB-generated.
        Insert: {
          merchant_id: string;
          description: string;
          amount_minor: number;
          currency?: string;
          expires_at?: string | null;
          created_by: string;
        };
        // No UPDATE grant for client roles; transitions run through workflow RPCs.
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "payment_requests_merchant_id_fkey";
            columns: ["merchant_id"];
            isOneToOne: false;
            referencedRelation: "merchants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_requests_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      payment_submissions: {
        Row: {
          id: string;
          payment_request_id: string;
          customer_user_id: string | null;
          provider_name: string | null;
          transaction_reference: string | null;
          evidence_object_path: string | null;
          idempotency_key: string | null;
          submitted_amount_minor: number | null;
          currency: string | null;
          status: PaymentSubmissionStatus;
          review_reason: string | null;
          reviewed_by: string | null;
          reviewed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        // Written exclusively via submit_payment_reference / review_payment_submission RPCs.
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "payment_submissions_payment_request_id_fkey";
            columns: ["payment_request_id"];
            isOneToOne: false;
            referencedRelation: "payment_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_submissions_customer_user_id_fkey";
            columns: ["customer_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "payment_submissions_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      receipts: {
        Row: {
          id: string;
          merchant_id: string | null;
          owner_user_id: string;
          storage_object_path: string;
          merchant_label: string | null;
          receipt_date: string | null;
          total_minor: number | null;
          currency: string | null;
          extraction_status: ReceiptExtractionStatus;
          created_at: string;
          updated_at: string;
        };
        // Matches column-level INSERT grant in 0006_receipts_and_manual_transactions.sql.
        // id, extraction_status, and timestamps are DB-generated; updates go through confirm_receipt_fields RPC.
        Insert: {
          merchant_id: string;
          owner_user_id: string;
          storage_object_path: string;
          merchant_label?: string | null;
          receipt_date?: string | null;
          total_minor?: number | null;
          currency?: string | null;
        };
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "receipts_merchant_id_fkey";
            columns: ["merchant_id"];
            isOneToOne: false;
            referencedRelation: "merchants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "receipts_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      transactions: {
        Row: {
          id: string;
          merchant_id: string | null;
          owner_user_id: string;
          payment_submission_id: string | null;
          receipt_id: string | null;
          transaction_type: TransactionType;
          description: string;
          category: string | null;
          amount_minor: number;
          currency: string;
          occurred_at: string;
          source: TransactionSource;
          created_at: string;
          updated_at: string;
        };
        // Written exclusively via workflow RPCs.
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "transactions_merchant_id_fkey";
            columns: ["merchant_id"];
            isOneToOne: false;
            referencedRelation: "merchants";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transactions_owner_user_id_fkey";
            columns: ["owner_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "transactions_payment_submission_id_fkey";
            columns: ["payment_submission_id"];
            isOneToOne: false;
            referencedRelation: "payment_submissions";
            referencedColumns: ["id"];
          },
        ];
      };
      provider_webhook_events: {
        Row: {
          id: string;
          provider_name: string;
          provider_event_id: string;
          submission_id: string;
          payload_hash: string;
          processed_at: string;
        };
        // Application roles cannot access provider webhook events. A future provider
        // integration requires a reviewed migration and explicit grants.
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "provider_webhook_events_submission_id_fkey";
            columns: ["submission_id"];
            isOneToOne: false;
            referencedRelation: "payment_submissions";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_events: {
        Row: {
          id: string;
          actor_user_id: string | null;
          merchant_id: string | null;
          entity_type: string;
          entity_id: string;
          action: string;
          previous_state: Json | null;
          new_state: Json | null;
          reason: string | null;
          created_at: string;
        };
        // Append-only: written exclusively by security-definer workflow functions.
        Insert: Record<string, never>;
        Update: Record<string, never>;
        Relationships: [
          {
            foreignKeyName: "audit_events_actor_user_id_fkey";
            columns: ["actor_user_id"];
            isOneToOne: false;
            referencedRelation: "profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "audit_events_merchant_id_fkey";
            columns: ["merchant_id"];
            isOneToOne: false;
            referencedRelation: "merchants";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      get_public_payment_request: {
        Args: {
          p_public_code: string;
        };
        Returns: {
          public_code: string;
          description: string;
          amount_minor: number;
          currency: string;
          status: string;
          expires_at: string | null;
          merchant_display_name: string;
        }[];
      };
      submit_payment_reference: {
        Args: {
          p_public_code: string;
          p_provider_name: string;
          p_transaction_reference: string;
          p_submitted_amount_minor: number;
          p_currency?: string | null;
          p_evidence_object_path?: string | null;
          p_idempotency_key?: string | null;
        };
        Returns: {
          submission_id: string;
          status: string;
          message: string;
        }[];
      };
      review_payment_submission: {
        Args: {
          p_submission_id: string;
          p_decision: string;
          p_reason?: string | null;
        };
        Returns: {
          submission_id: string;
          status: string;
          request_status: string;
          transaction_id: string | null;
          message: string;
        }[];
      };
      create_manual_transaction: {
        Args: {
          p_transaction_type: string;
          p_description: string;
          p_amount_minor: number;
          p_currency: string;
          p_category?: string | null;
          p_occurred_at?: string | null;
        };
        Returns: {
          id: string;
          merchant_id: string;
          owner_user_id: string;
          payment_submission_id: string | null;
          receipt_id: string | null;
          transaction_type: TransactionType;
          description: string;
          category: string | null;
          amount_minor: number;
          currency: string;
          occurred_at: string;
          source: TransactionSource;
          created_at: string;
          updated_at: string;
        }[];
      };
      confirm_receipt_fields: {
        Args: {
          p_receipt_id: string;
          p_merchant_label?: string | null;
          p_receipt_date?: string | null;
          p_total_minor?: number | null;
          p_currency?: string | null;
        };
        Returns: {
          id: string;
          merchant_id: string | null;
          owner_user_id: string;
          storage_object_path: string;
          merchant_label: string | null;
          receipt_date: string | null;
          total_minor: number | null;
          currency: string | null;
          extraction_status: ReceiptExtractionStatus;
          created_at: string;
          updated_at: string;
        }[];
      };
      record_receipt_extraction_result: {
        Args: {
          p_receipt_id: string;
          p_extraction_status: "needs_review" | "failed";
          p_merchant_label?: string | null;
          p_receipt_date?: string | null;
          p_total_minor?: number | null;
          p_currency?: string | null;
        };
        Returns: {
          id: string;
          merchant_id: string | null;
          owner_user_id: string;
          storage_object_path: string;
          merchant_label: string | null;
          receipt_date: string | null;
          total_minor: number | null;
          currency: string | null;
          extraction_status: ReceiptExtractionStatus;
          created_at: string;
          updated_at: string;
        }[];
      };
      verify_payment_submission_from_provider: {
        Args: {
          p_provider_name: string;
          p_provider_event_id: string;
          p_submission_id: string;
          p_amount_minor: number;
          p_currency: string;
          p_settlement_state: string;
          p_provider_reference?: string | null;
          p_payload_hash?: string | null;
        };
        Returns: {
          submission_id: string;
          status: string;
          request_status: string;
          transaction_id: string | null;
          event_id: string;
          idempotent_replay: boolean;
          message: string;
        }[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
