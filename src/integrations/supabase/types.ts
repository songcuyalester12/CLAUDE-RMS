export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.2";
  };
  public: {
    Tables: {
      approval_limits: {
        Row: {
          max_amount: number | null;
          purpose: Database["public"]["Enums"]["approval_purpose"];
          restaurant_id: string;
          role: Database["public"]["Enums"]["app_role"];
        };
        ComputedFields: never;
        Insert: {
          max_amount?: number | null;
          purpose: Database["public"]["Enums"]["approval_purpose"];
          restaurant_id: string;
          role: Database["public"]["Enums"]["app_role"];
        };
        Update: {
          max_amount?: number | null;
          purpose?: Database["public"]["Enums"]["approval_purpose"];
          restaurant_id?: string;
          role?: Database["public"]["Enums"]["app_role"];
        };
        Relationships: [
          {
            foreignKeyName: "approval_limits_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      audit_logs: {
        Row: {
          action: string;
          actor_id: string | null;
          actor_name: string;
          actor_role: Database["public"]["Enums"]["app_role"] | null;
          branch_ids: string[];
          entity: string;
          entity_id: string | null;
          entity_label: string | null;
          id: number;
          location: string | null;
          new_values: Json | null;
          occurred_at: string;
          old_values: Json | null;
          restaurant_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          action: string;
          actor_id?: string | null;
          actor_name: string;
          actor_role?: Database["public"]["Enums"]["app_role"] | null;
          branch_ids?: string[];
          entity: string;
          entity_id?: string | null;
          entity_label?: string | null;
          id?: never;
          location?: string | null;
          new_values?: Json | null;
          occurred_at?: string;
          old_values?: Json | null;
          restaurant_id?: string | null;
        };
        Update: {
          action?: string;
          actor_id?: string | null;
          actor_name?: string;
          actor_role?: Database["public"]["Enums"]["app_role"] | null;
          branch_ids?: string[];
          entity?: string;
          entity_id?: string | null;
          entity_label?: string | null;
          id?: never;
          location?: string | null;
          new_values?: Json | null;
          occurred_at?: string;
          old_values?: Json | null;
          restaurant_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "audit_logs_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      branches: {
        Row: {
          address: string | null;
          created_at: string;
          id: string;
          is_active: boolean;
          name: string;
          restaurant_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name: string;
          restaurant_id: string;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          restaurant_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "branches_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      document_counters: {
        Row: {
          kind: string;
          last_number: number;
        };
        ComputedFields: never;
        Insert: {
          kind: string;
          last_number: number;
        };
        Update: {
          kind?: string;
          last_number?: number;
        };
        Relationships: [];
      };
      employee_profiles: {
        Row: {
          created_at: string;
          full_name: string;
          id: string;
          is_active: boolean;
          must_change_password: boolean;
          updated_at: string;
          username: string | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          full_name: string;
          id: string;
          is_active?: boolean;
          must_change_password?: boolean;
          updated_at?: string;
          username?: string | null;
        };
        Update: {
          created_at?: string;
          full_name?: string;
          id?: string;
          is_active?: boolean;
          must_change_password?: boolean;
          updated_at?: string;
          username?: string | null;
        };
        Relationships: [];
      };
      ingredient_branches: {
        Row: {
          branch_id: string;
          ingredient_id: string;
          minimum_stock: number;
          storage_location_id: string | null;
        };
        ComputedFields: never;
        Insert: {
          branch_id: string;
          ingredient_id: string;
          minimum_stock?: number;
          storage_location_id?: string | null;
        };
        Update: {
          branch_id?: string;
          ingredient_id?: string;
          minimum_stock?: number;
          storage_location_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ingredient_branches_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ingredient_branches_ingredient_id_fkey";
            columns: ["ingredient_id"];
            isOneToOne: false;
            referencedRelation: "ingredients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ingredient_branches_storage_location_id_branch_id_fkey";
            columns: ["storage_location_id", "branch_id"];
            isOneToOne: false;
            referencedRelation: "storage_locations";
            referencedColumns: ["id", "branch_id"];
          },
        ];
      };
      ingredients: {
        Row: {
          base_unit: Database["public"]["Enums"]["stock_unit"];
          category: Database["public"]["Enums"]["ingredient_category"];
          code: string;
          created_at: string;
          id: string;
          is_active: boolean;
          name: string;
          purchase_unit: Database["public"]["Enums"]["stock_unit"];
          restaurant_id: string;
          units_per_purchase: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          base_unit: Database["public"]["Enums"]["stock_unit"];
          category: Database["public"]["Enums"]["ingredient_category"];
          code: string;
          created_at?: string;
          id: string;
          is_active?: boolean;
          name: string;
          purchase_unit: Database["public"]["Enums"]["stock_unit"];
          restaurant_id: string;
          units_per_purchase: number;
          updated_at?: string;
        };
        Update: {
          base_unit?: Database["public"]["Enums"]["stock_unit"];
          category?: Database["public"]["Enums"]["ingredient_category"];
          code?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          purchase_unit?: Database["public"]["Enums"]["stock_unit"];
          restaurant_id?: string;
          units_per_purchase?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ingredients_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      menu_categories: {
        Row: {
          created_at: string;
          id: string;
          is_active: boolean;
          name: string;
          restaurant_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id: string;
          is_active?: boolean;
          name: string;
          restaurant_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          restaurant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "menu_categories_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      menu_combo_items: {
        Row: {
          combo_id: string;
          quantity: number;
          size_id: string;
        };
        ComputedFields: never;
        Insert: {
          combo_id: string;
          quantity: number;
          size_id: string;
        };
        Update: {
          combo_id?: string;
          quantity?: number;
          size_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "menu_combo_items_combo_id_fkey";
            columns: ["combo_id"];
            isOneToOne: false;
            referencedRelation: "menu_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_combo_items_size_id_fkey";
            columns: ["size_id"];
            isOneToOne: false;
            referencedRelation: "menu_item_sizes";
            referencedColumns: ["id"];
          },
        ];
      };
      menu_item_add_ons: {
        Row: {
          add_on_id: string;
          menu_item_id: string;
        };
        ComputedFields: never;
        Insert: {
          add_on_id: string;
          menu_item_id: string;
        };
        Update: {
          add_on_id?: string;
          menu_item_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "menu_item_add_ons_add_on_id_fkey";
            columns: ["add_on_id"];
            isOneToOne: false;
            referencedRelation: "menu_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_item_add_ons_menu_item_id_fkey";
            columns: ["menu_item_id"];
            isOneToOne: false;
            referencedRelation: "menu_items";
            referencedColumns: ["id"];
          },
        ];
      };
      menu_item_branches: {
        Row: {
          branch_id: string;
          menu_item_id: string;
          status: Database["public"]["Enums"]["menu_status"];
        };
        ComputedFields: never;
        Insert: {
          branch_id: string;
          menu_item_id: string;
          status: Database["public"]["Enums"]["menu_status"];
        };
        Update: {
          branch_id?: string;
          menu_item_id?: string;
          status?: Database["public"]["Enums"]["menu_status"];
        };
        Relationships: [
          {
            foreignKeyName: "menu_item_branches_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_item_branches_menu_item_id_fkey";
            columns: ["menu_item_id"];
            isOneToOne: false;
            referencedRelation: "menu_items";
            referencedColumns: ["id"];
          },
        ];
      };
      menu_item_sizes: {
        Row: {
          id: string;
          is_active: boolean;
          menu_item_id: string;
          name: string;
          position: number;
        };
        ComputedFields: never;
        Insert: {
          id: string;
          is_active?: boolean;
          menu_item_id: string;
          name: string;
          position: number;
        };
        Update: {
          id?: string;
          is_active?: boolean;
          menu_item_id?: string;
          name?: string;
          position?: number;
        };
        Relationships: [
          {
            foreignKeyName: "menu_item_sizes_menu_item_id_fkey";
            columns: ["menu_item_id"];
            isOneToOne: false;
            referencedRelation: "menu_items";
            referencedColumns: ["id"];
          },
        ];
      };
      menu_items: {
        Row: {
          category_id: string;
          code: string;
          created_at: string;
          description: string | null;
          dine_in: boolean;
          id: string;
          image_path: string | null;
          kind: Database["public"]["Enums"]["menu_item_kind"];
          name: string;
          restaurant_id: string;
          takeout: boolean;
          target_food_cost_pct: number | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          category_id: string;
          code: string;
          created_at?: string;
          description?: string | null;
          dine_in: boolean;
          id: string;
          image_path?: string | null;
          kind: Database["public"]["Enums"]["menu_item_kind"];
          name: string;
          restaurant_id: string;
          takeout: boolean;
          target_food_cost_pct?: number | null;
          updated_at?: string;
        };
        Update: {
          category_id?: string;
          code?: string;
          created_at?: string;
          description?: string | null;
          dine_in?: boolean;
          id?: string;
          image_path?: string | null;
          kind?: Database["public"]["Enums"]["menu_item_kind"];
          name?: string;
          restaurant_id?: string;
          takeout?: boolean;
          target_food_cost_pct?: number | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "menu_items_category_id_fkey";
            columns: ["category_id"];
            isOneToOne: false;
            referencedRelation: "menu_categories";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_items_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      menu_price_lines: {
        Row: {
          previous_price: number | null;
          price: number;
          request_id: string;
          size_id: string;
        };
        ComputedFields: never;
        Insert: {
          previous_price?: number | null;
          price: number;
          request_id: string;
          size_id: string;
        };
        Update: {
          previous_price?: number | null;
          price?: number;
          request_id?: string;
          size_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "menu_price_lines_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "menu_price_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_price_lines_size_id_fkey";
            columns: ["size_id"];
            isOneToOne: false;
            referencedRelation: "menu_item_sizes";
            referencedColumns: ["id"];
          },
        ];
      };
      menu_price_requests: {
        Row: {
          branch_id: string;
          id: string;
          menu_item_id: string;
          number: number;
          reason: string;
          reference: string;
          requested_at: string;
          requested_by: string;
          review_note: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["menu_price_status"];
        };
        ComputedFields: never;
        Insert: {
          branch_id: string;
          id: string;
          menu_item_id: string;
          number?: number;
          reason: string;
          reference?: never;
          requested_at?: string;
          requested_by: string;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["menu_price_status"];
        };
        Update: {
          branch_id?: string;
          id?: string;
          menu_item_id?: string;
          number?: number;
          reason?: string;
          reference?: never;
          requested_at?: string;
          requested_by?: string;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["menu_price_status"];
        };
        Relationships: [
          {
            foreignKeyName: "menu_price_requests_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_price_requests_menu_item_id_fkey";
            columns: ["menu_item_id"];
            isOneToOne: false;
            referencedRelation: "menu_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_price_requests_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "menu_price_requests_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      owner_invitations: {
        Row: {
          accepted_at: string | null;
          email: string;
          full_name: string;
        };
        ComputedFields: never;
        Insert: {
          accepted_at?: string | null;
          email: string;
          full_name: string;
        };
        Update: {
          accepted_at?: string | null;
          email?: string;
          full_name?: string;
        };
        Relationships: [];
      };
      payment_methods: {
        Row: {
          created_at: string;
          id: string;
          is_active: boolean;
          name: string;
          needs_reference: boolean;
          restaurant_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name: string;
          needs_reference?: boolean;
          restaurant_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          needs_reference?: boolean;
          restaurant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "payment_methods_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      portion_checks: {
        Row: {
          actual_quantity: number;
          branch_id: string;
          checked_at: string;
          checked_by: string;
          id: string;
          is_outside: boolean;
          number: number;
          reason: string | null;
          reference: string;
          responsible_id: string;
          size_id: string;
          standard_cost: number | null;
          standard_quantity: number;
          tolerance_pct: number;
          unit: Database["public"]["Enums"]["stock_unit"];
          variance_pct: number;
          version_id: string;
          void_reason: string | null;
          voided_at: string | null;
          voided_by: string | null;
        };
        ComputedFields: never;
        Insert: {
          actual_quantity: number;
          branch_id: string;
          checked_at?: string;
          checked_by: string;
          id: string;
          is_outside?: never;
          number?: number;
          reason?: string | null;
          reference?: never;
          responsible_id: string;
          size_id: string;
          standard_cost?: number | null;
          standard_quantity: number;
          tolerance_pct: number;
          unit: Database["public"]["Enums"]["stock_unit"];
          variance_pct?: never;
          version_id: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Update: {
          actual_quantity?: number;
          branch_id?: string;
          checked_at?: string;
          checked_by?: string;
          id?: string;
          is_outside?: never;
          number?: number;
          reason?: string | null;
          reference?: never;
          responsible_id?: string;
          size_id?: string;
          standard_cost?: number | null;
          standard_quantity?: number;
          tolerance_pct?: number;
          unit?: Database["public"]["Enums"]["stock_unit"];
          variance_pct?: never;
          version_id?: string;
          void_reason?: string | null;
          voided_at?: string | null;
          voided_by?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "portion_checks_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "portion_checks_checked_by_fkey";
            columns: ["checked_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "portion_checks_responsible_id_fkey";
            columns: ["responsible_id"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "portion_checks_size_id_fkey";
            columns: ["size_id"];
            isOneToOne: false;
            referencedRelation: "menu_item_sizes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "portion_checks_version_id_fkey";
            columns: ["version_id"];
            isOneToOne: false;
            referencedRelation: "recipe_versions";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "portion_checks_voided_by_fkey";
            columns: ["voided_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      production_batches: {
        Row: {
          actual_quantity: number;
          batches: number;
          branch_id: string;
          entered_quantity: number;
          expected_quantity: number;
          expiry_date: string | null;
          id: string;
          input_cost: number | null;
          issues: NonNullable<Json>;
          number: number;
          output_ingredient_id: string;
          produced_at: string;
          produced_by: string;
          reference: string;
          remarks: string | null;
          reversal_reason: string | null;
          reversed_at: string | null;
          reversed_by: string | null;
          review_note: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["production_status"];
          storage_location_id: string;
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_factor: number;
          version_id: string;
        };
        ComputedFields: never;
        Insert: {
          actual_quantity: number;
          batches: number;
          branch_id: string;
          entered_quantity: number;
          expected_quantity: number;
          expiry_date?: string | null;
          id: string;
          input_cost?: number | null;
          issues?: NonNullable<Json>;
          number?: number;
          output_ingredient_id: string;
          produced_at?: string;
          produced_by: string;
          reference?: never;
          remarks?: string | null;
          reversal_reason?: string | null;
          reversed_at?: string | null;
          reversed_by?: string | null;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["production_status"];
          storage_location_id: string;
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_factor: number;
          version_id: string;
        };
        Update: {
          actual_quantity?: number;
          batches?: number;
          branch_id?: string;
          entered_quantity?: number;
          expected_quantity?: number;
          expiry_date?: string | null;
          id?: string;
          input_cost?: number | null;
          issues?: NonNullable<Json>;
          number?: number;
          output_ingredient_id?: string;
          produced_at?: string;
          produced_by?: string;
          reference?: never;
          remarks?: string | null;
          reversal_reason?: string | null;
          reversed_at?: string | null;
          reversed_by?: string | null;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["production_status"];
          storage_location_id?: string;
          unit?: Database["public"]["Enums"]["stock_unit"];
          unit_factor?: number;
          version_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "production_batches_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "production_batches_output_ingredient_id_fkey";
            columns: ["output_ingredient_id"];
            isOneToOne: false;
            referencedRelation: "ingredients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "production_batches_produced_by_fkey";
            columns: ["produced_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "production_batches_reversed_by_fkey";
            columns: ["reversed_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "production_batches_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "production_batches_storage_location_id_branch_id_fkey";
            columns: ["storage_location_id", "branch_id"];
            isOneToOne: false;
            referencedRelation: "storage_locations";
            referencedColumns: ["id", "branch_id"];
          },
          {
            foreignKeyName: "production_batches_version_id_fkey";
            columns: ["version_id"];
            isOneToOne: false;
            referencedRelation: "recipe_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      production_lines: {
        Row: {
          batch_id: string;
          entered_quantity: number;
          expected_quantity: number;
          ingredient_id: string;
          storage_location_id: string | null;
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_cost: number | null;
          unit_factor: number;
          used_quantity: number;
        };
        ComputedFields: never;
        Insert: {
          batch_id: string;
          entered_quantity: number;
          expected_quantity: number;
          ingredient_id: string;
          storage_location_id?: string | null;
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_cost?: number | null;
          unit_factor: number;
          used_quantity: number;
        };
        Update: {
          batch_id?: string;
          entered_quantity?: number;
          expected_quantity?: number;
          ingredient_id?: string;
          storage_location_id?: string | null;
          unit?: Database["public"]["Enums"]["stock_unit"];
          unit_cost?: number | null;
          unit_factor?: number;
          used_quantity?: number;
        };
        Relationships: [
          {
            foreignKeyName: "production_lines_batch_id_fkey";
            columns: ["batch_id"];
            isOneToOne: false;
            referencedRelation: "production_batches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "production_lines_ingredient_id_fkey";
            columns: ["ingredient_id"];
            isOneToOne: false;
            referencedRelation: "ingredients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "production_lines_storage_location_id_fkey";
            columns: ["storage_location_id"];
            isOneToOne: false;
            referencedRelation: "storage_locations";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_order_lines: {
        Row: {
          ingredient_id: string;
          order_id: string;
          quantity: number;
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_factor: number;
          unit_price: number;
        };
        ComputedFields: never;
        Insert: {
          ingredient_id: string;
          order_id: string;
          quantity: number;
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_factor: number;
          unit_price: number;
        };
        Update: {
          ingredient_id?: string;
          order_id?: string;
          quantity?: number;
          unit?: Database["public"]["Enums"]["stock_unit"];
          unit_factor?: number;
          unit_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_order_lines_ingredient_id_fkey";
            columns: ["ingredient_id"];
            isOneToOne: false;
            referencedRelation: "ingredients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_order_lines_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_orders: {
        Row: {
          branch_id: string;
          close_reason: string | null;
          closed_at: string | null;
          closed_by: string | null;
          created_at: string;
          created_by: string;
          discount: number;
          expected_date: string;
          id: string;
          number: number;
          payment_terms_days: number;
          reference: string;
          request_id: string;
          review_note: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["purchase_order_status"];
          submitted_at: string;
          submitted_by: string;
          subtotal: number;
          supplier_id: string;
          tax: number;
          tax_mode: Database["public"]["Enums"]["purchase_tax_mode"];
          tax_rate_pct: number;
          total: number;
          purchase_order_makers: string[] | null;
        };
        ComputedFields: "purchase_order_makers";
        Insert: {
          branch_id: string;
          close_reason?: string | null;
          closed_at?: string | null;
          closed_by?: string | null;
          created_at?: string;
          created_by: string;
          discount: number;
          expected_date: string;
          id: string;
          number?: number;
          payment_terms_days: number;
          reference?: never;
          request_id: string;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status: Database["public"]["Enums"]["purchase_order_status"];
          submitted_at?: string;
          submitted_by: string;
          subtotal: number;
          supplier_id: string;
          tax: number;
          tax_mode: Database["public"]["Enums"]["purchase_tax_mode"];
          tax_rate_pct: number;
          total: number;
        };
        Update: {
          branch_id?: string;
          close_reason?: string | null;
          closed_at?: string | null;
          closed_by?: string | null;
          created_at?: string;
          created_by?: string;
          discount?: number;
          expected_date?: string;
          id?: string;
          number?: number;
          payment_terms_days?: number;
          reference?: never;
          request_id?: string;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["purchase_order_status"];
          submitted_at?: string;
          submitted_by?: string;
          subtotal?: number;
          supplier_id?: string;
          tax?: number;
          tax_mode?: Database["public"]["Enums"]["purchase_tax_mode"];
          tax_rate_pct?: number;
          total?: number;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_orders_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_closed_by_fkey";
            columns: ["closed_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "purchase_requests";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_submitted_by_fkey";
            columns: ["submitted_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_orders_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_request_lines: {
        Row: {
          ingredient_id: string;
          quantity: number;
          request_id: string;
          stock_when_sent: number | null;
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_factor: number;
          unit_price: number;
        };
        ComputedFields: never;
        Insert: {
          ingredient_id: string;
          quantity: number;
          request_id: string;
          stock_when_sent?: number | null;
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_factor: number;
          unit_price: number;
        };
        Update: {
          ingredient_id?: string;
          quantity?: number;
          request_id?: string;
          stock_when_sent?: number | null;
          unit?: Database["public"]["Enums"]["stock_unit"];
          unit_factor?: number;
          unit_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_request_lines_ingredient_id_fkey";
            columns: ["ingredient_id"];
            isOneToOne: false;
            referencedRelation: "ingredients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_request_lines_request_id_fkey";
            columns: ["request_id"];
            isOneToOne: false;
            referencedRelation: "purchase_requests";
            referencedColumns: ["id"];
          },
        ];
      };
      purchase_requests: {
        Row: {
          branch_id: string;
          created_at: string;
          id: string;
          number: number;
          reason: string;
          reference: string;
          requested_by: string;
          required_date: string | null;
          review_note: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["purchase_request_status"];
          submitted_at: string | null;
          supplier_id: string | null;
          total: number;
        };
        ComputedFields: never;
        Insert: {
          branch_id: string;
          created_at?: string;
          id: string;
          number?: number;
          reason?: string;
          reference?: never;
          requested_by: string;
          required_date?: string | null;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["purchase_request_status"];
          submitted_at?: string | null;
          supplier_id?: string | null;
          total?: number;
        };
        Update: {
          branch_id?: string;
          created_at?: string;
          id?: string;
          number?: number;
          reason?: string;
          reference?: never;
          requested_by?: string;
          required_date?: string | null;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["purchase_request_status"];
          submitted_at?: string | null;
          supplier_id?: string | null;
          total?: number;
        };
        Relationships: [
          {
            foreignKeyName: "purchase_requests_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_requests_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_requests_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "purchase_requests_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      recipe_cost_snapshots: {
        Row: {
          branch_id: string;
          food_cost: number | null;
          lines: NonNullable<Json>;
          missing: string[];
          packaging_dine_in: number | null;
          packaging_takeout: number | null;
          taken_at: string;
          version_id: string;
        };
        ComputedFields: never;
        Insert: {
          branch_id: string;
          food_cost?: number | null;
          lines: NonNullable<Json>;
          missing: string[];
          packaging_dine_in?: number | null;
          packaging_takeout?: number | null;
          taken_at?: string;
          version_id: string;
        };
        Update: {
          branch_id?: string;
          food_cost?: number | null;
          lines?: NonNullable<Json>;
          missing?: string[];
          packaging_dine_in?: number | null;
          packaging_takeout?: number | null;
          taken_at?: string;
          version_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "recipe_cost_snapshots_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recipe_cost_snapshots_version_id_fkey";
            columns: ["version_id"];
            isOneToOne: false;
            referencedRelation: "recipe_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      recipe_lines: {
        Row: {
          base_quantity: number;
          ingredient_id: string;
          is_packaging: boolean;
          loss_pct: number;
          position: number;
          quantity: number;
          takeout_only: boolean;
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_factor: number;
          version_id: string;
        };
        ComputedFields: never;
        Insert: {
          base_quantity: number;
          ingredient_id: string;
          is_packaging?: boolean;
          loss_pct?: number;
          position: number;
          quantity: number;
          takeout_only?: boolean;
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_factor: number;
          version_id: string;
        };
        Update: {
          base_quantity?: number;
          ingredient_id?: string;
          is_packaging?: boolean;
          loss_pct?: number;
          position?: number;
          quantity?: number;
          takeout_only?: boolean;
          unit?: Database["public"]["Enums"]["stock_unit"];
          unit_factor?: number;
          version_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "recipe_lines_ingredient_id_fkey";
            columns: ["ingredient_id"];
            isOneToOne: false;
            referencedRelation: "ingredients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recipe_lines_version_id_fkey";
            columns: ["version_id"];
            isOneToOne: false;
            referencedRelation: "recipe_versions";
            referencedColumns: ["id"];
          },
        ];
      };
      recipe_versions: {
        Row: {
          approved_at: string | null;
          change_note: string | null;
          cooking_yield_pct: number;
          created_at: string;
          created_by: string;
          id: string;
          instructions: string | null;
          name: string;
          output_base: number | null;
          output_quantity: number | null;
          output_unit: Database["public"]["Enums"]["stock_unit"] | null;
          recipe_id: string;
          replaced_at: string | null;
          review_note: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          serving_size: number | null;
          serving_unit: Database["public"]["Enums"]["stock_unit"] | null;
          servings: number | null;
          sizes: NonNullable<Json>;
          status: Database["public"]["Enums"]["recipe_status"];
          submitted_at: string | null;
          tolerance_pct: number;
          version: number;
        };
        ComputedFields: never;
        Insert: {
          approved_at?: string | null;
          change_note?: string | null;
          cooking_yield_pct?: number;
          created_at?: string;
          created_by: string;
          id: string;
          instructions?: string | null;
          name: string;
          output_base?: number | null;
          output_quantity?: number | null;
          output_unit?: Database["public"]["Enums"]["stock_unit"] | null;
          recipe_id: string;
          replaced_at?: string | null;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          serving_size?: number | null;
          serving_unit?: Database["public"]["Enums"]["stock_unit"] | null;
          servings?: number | null;
          sizes?: NonNullable<Json>;
          status?: Database["public"]["Enums"]["recipe_status"];
          submitted_at?: string | null;
          tolerance_pct: number;
          version: number;
        };
        Update: {
          approved_at?: string | null;
          change_note?: string | null;
          cooking_yield_pct?: number;
          created_at?: string;
          created_by?: string;
          id?: string;
          instructions?: string | null;
          name?: string;
          output_base?: number | null;
          output_quantity?: number | null;
          output_unit?: Database["public"]["Enums"]["stock_unit"] | null;
          recipe_id?: string;
          replaced_at?: string | null;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          serving_size?: number | null;
          serving_unit?: Database["public"]["Enums"]["stock_unit"] | null;
          servings?: number | null;
          sizes?: NonNullable<Json>;
          status?: Database["public"]["Enums"]["recipe_status"];
          submitted_at?: string | null;
          tolerance_pct?: number;
          version?: number;
        };
        Relationships: [
          {
            foreignKeyName: "recipe_versions_created_by_fkey";
            columns: ["created_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recipe_versions_recipe_id_fkey";
            columns: ["recipe_id"];
            isOneToOne: false;
            referencedRelation: "recipes";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recipe_versions_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      recipes: {
        Row: {
          created_at: string;
          id: string;
          kind: Database["public"]["Enums"]["recipe_kind"];
          menu_item_id: string | null;
          number: number;
          output_ingredient_id: string | null;
          reference: string;
          restaurant_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id: string;
          kind: Database["public"]["Enums"]["recipe_kind"];
          menu_item_id?: string | null;
          number?: number;
          output_ingredient_id?: string | null;
          reference?: never;
          restaurant_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["recipe_kind"];
          menu_item_id?: string | null;
          number?: number;
          output_ingredient_id?: string | null;
          reference?: never;
          restaurant_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "recipes_menu_item_id_fkey";
            columns: ["menu_item_id"];
            isOneToOne: true;
            referencedRelation: "menu_items";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recipes_output_ingredient_id_fkey";
            columns: ["output_ingredient_id"];
            isOneToOne: true;
            referencedRelation: "ingredients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "recipes_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      restaurant_settings: {
        Row: {
          portion_tolerance_pct: number;
          price_alert_pct: number;
          price_tolerance_pct: number;
          production_rule: Database["public"]["Enums"]["production_rule"];
          quantity_tolerance_pct: number;
          restaurant_id: string;
          target_food_cost_pct: number;
          tax_registration: Database["public"]["Enums"]["tax_registration"];
          updated_at: string;
          vat_rate_pct: number;
          wastage_limit_pct: number;
          yield_tolerance_pct: number;
        };
        ComputedFields: never;
        Insert: {
          portion_tolerance_pct?: number;
          price_alert_pct?: number;
          price_tolerance_pct?: number;
          production_rule?: Database["public"]["Enums"]["production_rule"];
          quantity_tolerance_pct?: number;
          restaurant_id: string;
          target_food_cost_pct?: number;
          tax_registration?: Database["public"]["Enums"]["tax_registration"];
          updated_at?: string;
          vat_rate_pct?: number;
          wastage_limit_pct?: number;
          yield_tolerance_pct?: number;
        };
        Update: {
          portion_tolerance_pct?: number;
          price_alert_pct?: number;
          price_tolerance_pct?: number;
          production_rule?: Database["public"]["Enums"]["production_rule"];
          quantity_tolerance_pct?: number;
          restaurant_id?: string;
          target_food_cost_pct?: number;
          tax_registration?: Database["public"]["Enums"]["tax_registration"];
          updated_at?: string;
          vat_rate_pct?: number;
          wastage_limit_pct?: number;
          yield_tolerance_pct?: number;
        };
        Relationships: [
          {
            foreignKeyName: "restaurant_settings_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: true;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      restaurants: {
        Row: {
          created_at: string;
          id: string;
          is_active: boolean;
          name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      role_modules: {
        Row: {
          module_id: string;
          role: Database["public"]["Enums"]["app_role"];
        };
        ComputedFields: never;
        Insert: {
          module_id: string;
          role: Database["public"]["Enums"]["app_role"];
        };
        Update: {
          module_id?: string;
          role?: Database["public"]["Enums"]["app_role"];
        };
        Relationships: [];
      };
      role_permissions: {
        Row: {
          permission: string;
          role: Database["public"]["Enums"]["app_role"];
        };
        ComputedFields: never;
        Insert: {
          permission: string;
          role: Database["public"]["Enums"]["app_role"];
        };
        Update: {
          permission?: string;
          role?: Database["public"]["Enums"]["app_role"];
        };
        Relationships: [];
      };
      stock_count_lines: {
        Row: {
          branch_id: string;
          count_id: string;
          counted_at: string | null;
          counted_quantity: number | null;
          entered_quantity: number | null;
          expected_quantity: number | null;
          explanation: string | null;
          ingredient_id: string;
          unit: Database["public"]["Enums"]["stock_unit"];
        };
        ComputedFields: never;
        Insert: {
          branch_id: string;
          count_id: string;
          counted_at?: string | null;
          counted_quantity?: number | null;
          entered_quantity?: number | null;
          expected_quantity?: number | null;
          explanation?: string | null;
          ingredient_id: string;
          unit: Database["public"]["Enums"]["stock_unit"];
        };
        Update: {
          branch_id?: string;
          count_id?: string;
          counted_at?: string | null;
          counted_quantity?: number | null;
          entered_quantity?: number | null;
          expected_quantity?: number | null;
          explanation?: string | null;
          ingredient_id?: string;
          unit?: Database["public"]["Enums"]["stock_unit"];
        };
        Relationships: [
          {
            foreignKeyName: "stock_count_lines_count_id_branch_id_fkey";
            columns: ["count_id", "branch_id"];
            isOneToOne: false;
            referencedRelation: "stock_counts";
            referencedColumns: ["id", "branch_id"];
          },
          {
            foreignKeyName: "stock_count_lines_ingredient_id_fkey";
            columns: ["ingredient_id"];
            isOneToOne: false;
            referencedRelation: "ingredients";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_counts: {
        Row: {
          branch_id: string;
          count_date: string;
          counted_by: string;
          created_at: string;
          id: string;
          is_blind: boolean;
          number: number;
          reference: string;
          review_note: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["stock_count_status"];
          storage_location_id: string;
          submitted_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          branch_id: string;
          count_date: string;
          counted_by: string;
          created_at?: string;
          id: string;
          is_blind: boolean;
          number?: never;
          reference?: never;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["stock_count_status"];
          storage_location_id: string;
          submitted_at?: string | null;
        };
        Update: {
          branch_id?: string;
          count_date?: string;
          counted_by?: string;
          created_at?: string;
          id?: string;
          is_blind?: boolean;
          number?: never;
          reference?: never;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["stock_count_status"];
          storage_location_id?: string;
          submitted_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "stock_counts_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_counts_counted_by_fkey";
            columns: ["counted_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_counts_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_counts_storage_location_id_branch_id_fkey";
            columns: ["storage_location_id", "branch_id"];
            isOneToOne: false;
            referencedRelation: "storage_locations";
            referencedColumns: ["id", "branch_id"];
          },
        ];
      };
      stock_movements: {
        Row: {
          approved_by: string | null;
          branch_id: string;
          counts_as: Database["public"]["Enums"]["stock_movement_type"];
          entered_quantity: number;
          id: number;
          ingredient_id: string;
          occurred_at: string;
          quantity: number;
          reason: string;
          reference: string;
          responsible_id: string;
          reverses_id: number | null;
          source_key: string;
          storage_location_id: string | null;
          type: Database["public"]["Enums"]["stock_movement_type"];
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_cost: number;
          unit_factor: number;
          value: number;
        };
        ComputedFields: never;
        Insert: {
          approved_by?: string | null;
          branch_id: string;
          counts_as: Database["public"]["Enums"]["stock_movement_type"];
          entered_quantity: number;
          id?: never;
          ingredient_id: string;
          occurred_at?: string;
          quantity: number;
          reason: string;
          reference?: never;
          responsible_id: string;
          reverses_id?: number | null;
          source_key: string;
          storage_location_id?: string | null;
          type: Database["public"]["Enums"]["stock_movement_type"];
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_cost: number;
          unit_factor: number;
          value: number;
        };
        Update: {
          approved_by?: string | null;
          branch_id?: string;
          counts_as?: Database["public"]["Enums"]["stock_movement_type"];
          entered_quantity?: number;
          id?: never;
          ingredient_id?: string;
          occurred_at?: string;
          quantity?: number;
          reason?: string;
          reference?: never;
          responsible_id?: string;
          reverses_id?: number | null;
          source_key?: string;
          storage_location_id?: string | null;
          type?: Database["public"]["Enums"]["stock_movement_type"];
          unit?: Database["public"]["Enums"]["stock_unit"];
          unit_cost?: number;
          unit_factor?: number;
          value?: number;
        };
        Relationships: [
          {
            foreignKeyName: "stock_movements_approved_by_fkey";
            columns: ["approved_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_ingredient_id_fkey";
            columns: ["ingredient_id"];
            isOneToOne: false;
            referencedRelation: "ingredients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_responsible_id_fkey";
            columns: ["responsible_id"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_reverses_id_fkey";
            columns: ["reverses_id"];
            isOneToOne: true;
            referencedRelation: "stock_movements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_movements_storage_location_id_branch_id_fkey";
            columns: ["storage_location_id", "branch_id"];
            isOneToOne: false;
            referencedRelation: "storage_locations";
            referencedColumns: ["id", "branch_id"];
          },
        ];
      };
      stock_receipt_lines: {
        Row: {
          accepted_quantity: number;
          condition: Database["public"]["Enums"]["item_condition"];
          delivered_quantity: number;
          expected_quantity: number;
          expiry_date: string | null;
          ingredient_id: string;
          net_cost: number;
          order_net_cost: number;
          receipt_id: string;
          rejected_quantity: number;
          remarks: string | null;
          storage_location_id: string | null;
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_factor: number;
          unit_price: number;
        };
        ComputedFields: never;
        Insert: {
          accepted_quantity?: never;
          condition: Database["public"]["Enums"]["item_condition"];
          delivered_quantity: number;
          expected_quantity: number;
          expiry_date?: string | null;
          ingredient_id: string;
          net_cost: number;
          order_net_cost: number;
          receipt_id: string;
          rejected_quantity: number;
          remarks?: string | null;
          storage_location_id?: string | null;
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_factor: number;
          unit_price: number;
        };
        Update: {
          accepted_quantity?: never;
          condition?: Database["public"]["Enums"]["item_condition"];
          delivered_quantity?: number;
          expected_quantity?: number;
          expiry_date?: string | null;
          ingredient_id?: string;
          net_cost?: number;
          order_net_cost?: number;
          receipt_id?: string;
          rejected_quantity?: number;
          remarks?: string | null;
          storage_location_id?: string | null;
          unit?: Database["public"]["Enums"]["stock_unit"];
          unit_factor?: number;
          unit_price?: number;
        };
        Relationships: [
          {
            foreignKeyName: "stock_receipt_lines_ingredient_id_fkey";
            columns: ["ingredient_id"];
            isOneToOne: false;
            referencedRelation: "ingredients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_receipt_lines_receipt_id_fkey";
            columns: ["receipt_id"];
            isOneToOne: false;
            referencedRelation: "purchase_prices";
            referencedColumns: ["receipt_id"];
          },
          {
            foreignKeyName: "stock_receipt_lines_receipt_id_fkey";
            columns: ["receipt_id"];
            isOneToOne: false;
            referencedRelation: "stock_receipts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_receipt_lines_storage_location_id_fkey";
            columns: ["storage_location_id"];
            isOneToOne: false;
            referencedRelation: "storage_locations";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_receipts: {
        Row: {
          branch_id: string;
          discount: number;
          document_date: string;
          document_key: string;
          document_no: string;
          document_path: string | null;
          document_type: string;
          due_date: string;
          id: string;
          is_final: boolean;
          issues: NonNullable<Json>;
          number: number;
          order_id: string;
          received_at: string;
          received_by: string;
          reference: string;
          remarks: string | null;
          reversal_reason: string | null;
          reversed_at: string | null;
          reversed_by: string | null;
          review_note: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["stock_receipt_status"];
          subtotal: number;
          supplier_id: string;
          tax: number;
          tax_mode: Database["public"]["Enums"]["purchase_tax_mode"];
          tax_rate_pct: number;
          total: number;
        };
        ComputedFields: never;
        Insert: {
          branch_id: string;
          discount: number;
          document_date: string;
          document_key?: never;
          document_no: string;
          document_path?: string | null;
          document_type: string;
          due_date: string;
          id: string;
          is_final: boolean;
          issues?: NonNullable<Json>;
          number?: number;
          order_id: string;
          received_at?: string;
          received_by: string;
          reference?: never;
          remarks?: string | null;
          reversal_reason?: string | null;
          reversed_at?: string | null;
          reversed_by?: string | null;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["stock_receipt_status"];
          subtotal: number;
          supplier_id: string;
          tax: number;
          tax_mode: Database["public"]["Enums"]["purchase_tax_mode"];
          tax_rate_pct: number;
          total: number;
        };
        Update: {
          branch_id?: string;
          discount?: number;
          document_date?: string;
          document_key?: never;
          document_no?: string;
          document_path?: string | null;
          document_type?: string;
          due_date?: string;
          id?: string;
          is_final?: boolean;
          issues?: NonNullable<Json>;
          number?: number;
          order_id?: string;
          received_at?: string;
          received_by?: string;
          reference?: never;
          remarks?: string | null;
          reversal_reason?: string | null;
          reversed_at?: string | null;
          reversed_by?: string | null;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["stock_receipt_status"];
          subtotal?: number;
          supplier_id?: string;
          tax?: number;
          tax_mode?: Database["public"]["Enums"]["purchase_tax_mode"];
          tax_rate_pct?: number;
          total?: number;
        };
        Relationships: [
          {
            foreignKeyName: "stock_receipts_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_receipts_order_id_fkey";
            columns: ["order_id"];
            isOneToOne: false;
            referencedRelation: "purchase_orders";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_receipts_received_by_fkey";
            columns: ["received_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_receipts_reversed_by_fkey";
            columns: ["reversed_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_receipts_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_receipts_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      stock_requests: {
        Row: {
          branch_id: string;
          id: string;
          ingredient_id: string;
          kind: Database["public"]["Enums"]["stock_request_kind"];
          number: number;
          quantity: number;
          reason: string;
          reference: string;
          requested_at: string;
          requested_by: string;
          reverses_id: number | null;
          review_note: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["review_status"];
          storage_location_id: string;
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_cost: number | null;
          unit_factor: number;
        };
        ComputedFields: never;
        Insert: {
          branch_id: string;
          id: string;
          ingredient_id: string;
          kind: Database["public"]["Enums"]["stock_request_kind"];
          number?: never;
          quantity: number;
          reason: string;
          reference?: never;
          requested_at?: string;
          requested_by: string;
          reverses_id?: number | null;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["review_status"];
          storage_location_id: string;
          unit: Database["public"]["Enums"]["stock_unit"];
          unit_cost?: number | null;
          unit_factor: number;
        };
        Update: {
          branch_id?: string;
          id?: string;
          ingredient_id?: string;
          kind?: Database["public"]["Enums"]["stock_request_kind"];
          number?: never;
          quantity?: number;
          reason?: string;
          reference?: never;
          requested_at?: string;
          requested_by?: string;
          reverses_id?: number | null;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["review_status"];
          storage_location_id?: string;
          unit?: Database["public"]["Enums"]["stock_unit"];
          unit_cost?: number | null;
          unit_factor?: number;
        };
        Relationships: [
          {
            foreignKeyName: "stock_requests_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_requests_ingredient_id_fkey";
            columns: ["ingredient_id"];
            isOneToOne: false;
            referencedRelation: "ingredients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_requests_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_requests_reverses_id_fkey";
            columns: ["reverses_id"];
            isOneToOne: false;
            referencedRelation: "stock_movements";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_requests_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_requests_storage_location_id_branch_id_fkey";
            columns: ["storage_location_id", "branch_id"];
            isOneToOne: false;
            referencedRelation: "storage_locations";
            referencedColumns: ["id", "branch_id"];
          },
        ];
      };
      storage_locations: {
        Row: {
          branch_id: string;
          created_at: string;
          id: string;
          is_active: boolean;
          name: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          branch_id: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name: string;
          updated_at?: string;
        };
        Update: {
          branch_id?: string;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "storage_locations_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_ingredients: {
        Row: {
          ingredient_id: string;
          supplier_id: string;
        };
        ComputedFields: never;
        Insert: {
          ingredient_id: string;
          supplier_id: string;
        };
        Update: {
          ingredient_id?: string;
          supplier_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_ingredients_ingredient_id_fkey";
            columns: ["ingredient_id"];
            isOneToOne: false;
            referencedRelation: "ingredients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_ingredients_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_payment_lines: {
        Row: {
          amount: number;
          payment_id: string;
          receipt_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          payment_id: string;
          receipt_id: string;
        };
        Update: {
          amount?: number;
          payment_id?: string;
          receipt_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_payment_lines_payment_id_fkey";
            columns: ["payment_id"];
            isOneToOne: false;
            referencedRelation: "supplier_payments";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_payment_lines_receipt_id_fkey";
            columns: ["receipt_id"];
            isOneToOne: false;
            referencedRelation: "purchase_prices";
            referencedColumns: ["receipt_id"];
          },
          {
            foreignKeyName: "supplier_payment_lines_receipt_id_fkey";
            columns: ["receipt_id"];
            isOneToOne: false;
            referencedRelation: "stock_receipts";
            referencedColumns: ["id"];
          },
        ];
      };
      supplier_payments: {
        Row: {
          amount: number;
          branch_id: string;
          id: string;
          method_id: string;
          note: string | null;
          number: number;
          paid_at: string | null;
          paid_by: string | null;
          paid_on: string | null;
          payment_reference: string | null;
          proof_path: string | null;
          reference: string;
          reference_key: string | null;
          requested_at: string;
          requested_by: string;
          reversal_reason: string | null;
          reversed_at: string | null;
          reversed_by: string | null;
          review_note: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["supplier_payment_status"];
          supplier_id: string;
        };
        ComputedFields: never;
        Insert: {
          amount: number;
          branch_id: string;
          id: string;
          method_id: string;
          note?: string | null;
          number?: number;
          paid_at?: string | null;
          paid_by?: string | null;
          paid_on?: string | null;
          payment_reference?: string | null;
          proof_path?: string | null;
          reference?: never;
          reference_key?: never;
          requested_at?: string;
          requested_by: string;
          reversal_reason?: string | null;
          reversed_at?: string | null;
          reversed_by?: string | null;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["supplier_payment_status"];
          supplier_id: string;
        };
        Update: {
          amount?: number;
          branch_id?: string;
          id?: string;
          method_id?: string;
          note?: string | null;
          number?: number;
          paid_at?: string | null;
          paid_by?: string | null;
          paid_on?: string | null;
          payment_reference?: string | null;
          proof_path?: string | null;
          reference?: never;
          reference_key?: never;
          requested_at?: string;
          requested_by?: string;
          reversal_reason?: string | null;
          reversed_at?: string | null;
          reversed_by?: string | null;
          review_note?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["supplier_payment_status"];
          supplier_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "supplier_payments_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_payments_method_id_fkey";
            columns: ["method_id"];
            isOneToOne: false;
            referencedRelation: "payment_methods";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_payments_paid_by_fkey";
            columns: ["paid_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_payments_requested_by_fkey";
            columns: ["requested_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_payments_reversed_by_fkey";
            columns: ["reversed_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_payments_reviewed_by_fkey";
            columns: ["reviewed_by"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "supplier_payments_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
      suppliers: {
        Row: {
          address: string | null;
          code: string;
          contact_person: string | null;
          created_at: string;
          id: string;
          is_active: boolean;
          name: string;
          payment_terms_days: number;
          phone: string | null;
          restaurant_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          address?: string | null;
          code: string;
          contact_person?: string | null;
          created_at?: string;
          id: string;
          is_active?: boolean;
          name: string;
          payment_terms_days?: number;
          phone?: string | null;
          restaurant_id: string;
          updated_at?: string;
        };
        Update: {
          address?: string | null;
          code?: string;
          contact_person?: string | null;
          created_at?: string;
          id?: string;
          is_active?: boolean;
          name?: string;
          payment_terms_days?: number;
          phone?: string | null;
          restaurant_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "suppliers_restaurant_id_fkey";
            columns: ["restaurant_id"];
            isOneToOne: false;
            referencedRelation: "restaurants";
            referencedColumns: ["id"];
          },
        ];
      };
      user_branch_assignments: {
        Row: {
          branch_id: string;
          created_at: string;
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          branch_id: string;
          created_at?: string;
          user_id: string;
        };
        Update: {
          branch_id?: string;
          created_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_branch_assignments_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "user_branch_assignments_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
      user_roles: {
        Row: {
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_roles_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: true;
            referencedRelation: "employee_profiles";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      purchase_prices: {
        Row: {
          branch_id: string | null;
          ingredient_id: string | null;
          previous: number | null;
          price: number | null;
          quantity: number | null;
          receipt_id: string | null;
          received_at: string | null;
          supplier_id: string | null;
          usual: number | null;
        };
        ComputedFields: never;
        Relationships: [
          {
            foreignKeyName: "stock_receipt_lines_ingredient_id_fkey";
            columns: ["ingredient_id"];
            isOneToOne: false;
            referencedRelation: "ingredients";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_receipts_branch_id_fkey";
            columns: ["branch_id"];
            isOneToOne: false;
            referencedRelation: "branches";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stock_receipts_supplier_id_fkey";
            columns: ["supplier_id"];
            isOneToOne: false;
            referencedRelation: "suppliers";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Functions: {
      accepted_so_far: {
        Args: {
          _ingredient_id: string;
          _order_id: string;
          _posted_only?: boolean;
        };
        Returns: number;
      };
      apply_stock_request: {
        Args: { _id: string; _note: string };
        Returns: undefined;
      };
      average_cost: {
        Args: { _branch_id: string; _ingredient_id: string };
        Returns: number;
      };
      begin_password_reset: { Args: { _user_id: string }; Returns: undefined };
      branch_labels: { Args: { _branch_ids: string[] }; Returns: string[] };
      can_approve_amount: {
        Args: {
          _amount: number;
          _branch_id: string;
          _made_by: string[];
          _purpose: Database["public"]["Enums"]["approval_purpose"];
        };
        Returns: boolean;
      };
      can_approve_for: { Args: { _person_id: string }; Returns: boolean };
      can_do: { Args: { _permission: string }; Returns: boolean };
      can_grant_access: {
        Args: {
          _branch_ids: string[];
          _role: Database["public"]["Enums"]["app_role"];
        };
        Returns: boolean;
      };
      can_manage_employee: { Args: { _user_id: string }; Returns: boolean };
      can_review_work: {
        Args: { _made_by: string; _permission: string };
        Returns: boolean;
      };
      can_use_module: { Args: { _module_id: string }; Returns: boolean };
      cancel_menu_prices: { Args: { _id: string }; Returns: undefined };
      cancel_purchase_request: {
        Args: { _id: string; _reason: string };
        Returns: undefined;
      };
      cancel_recipe_version: {
        Args: { _version_id: string };
        Returns: undefined;
      };
      cancel_stock_count: { Args: { _id: string }; Returns: undefined };
      cancel_supplier_payment: {
        Args: { _id: string; _reason: string };
        Returns: undefined;
      };
      close_purchase_order: {
        Args: { _id: string; _reason: string };
        Returns: undefined;
      };
      complete_supplier_payment: {
        Args: {
          _id: string;
          _paid_on: string;
          _payment_reference: string;
          _proof_path: string;
        };
        Returns: undefined;
      };
      count_pending_purchase_approvals: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      count_pending_stock_reviews: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      count_price_approvals: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      count_recipe_approvals: {
        Args: Record<PropertyKey, never>;
        Returns: number;
      };
      create_restaurant: {
        Args: { _address: string; _branch_name: string; _name: string };
        Returns: string;
      };
      current_costs: {
        Args: { _branch_id: string };
        Returns: {
          estimated: boolean;
          item_id: string;
          unit_cost: number;
        }[];
      };
      decide_menu_prices: {
        Args: { _approve: boolean; _id: string; _note: string };
        Returns: undefined;
      };
      decide_purchase_order: {
        Args: { _approve: boolean; _by: string; _id: string; _note: string };
        Returns: undefined;
      };
      decide_purchase_request: {
        Args: { _approve: boolean; _id: string; _note: string };
        Returns: undefined;
      };
      decide_recipe: {
        Args: { _approve: boolean; _note: string; _version_id: string };
        Returns: undefined;
      };
      decide_supplier_payment: {
        Args: { _approve: boolean; _id: string; _note: string };
        Returns: undefined;
      };
      document_history: { Args: { _ids: string[] }; Returns: Json };
      document_key: { Args: { _text: string }; Returns: string };
      document_uploaded: {
        Args: { _branch_id: string; _path: string };
        Returns: boolean;
      };
      employee_snapshot: { Args: { _user_id: string }; Returns: Json };
      finish_password_change: { Args: { _user_id: string }; Returns: undefined };
      finish_stock_request: { Args: { _id: string }; Returns: Json };
      food_cost_events: {
        Args: { _branch_id: string; _from: string; _to: string };
        Returns: Json;
      };
      get_menu_item_history: { Args: { _id: string }; Returns: Json };
      get_my_access: { Args: Record<PropertyKey, never>; Returns: Json };
      get_production_batch: { Args: { _id: string }; Returns: Json };
      get_production_plan: {
        Args: { _branch_id: string; _recipe_id: string };
        Returns: Json;
      };
      get_purchase_order: { Args: { _id: string }; Returns: Json };
      get_purchase_request: { Args: { _id: string }; Returns: Json };
      get_recipe: { Args: { _id: string }; Returns: Json };
      get_stock_count: { Args: { _id: string }; Returns: Json };
      get_stock_receipt: { Args: { _id: string }; Returns: Json };
      ingredient_snapshot: { Args: { _id: string }; Returns: Json };
      inventory_overview: {
        Args: { _branch_id?: string; _from?: string; _location_id?: string };
        Returns: Json;
      };
      last_purchase: {
        Args: { _branch_id: string; _ingredient_id: string };
        Returns: Json;
      };
      list_branch_staff: { Args: { _branch_id: string }; Returns: Json };
      pos_sales_report: {
        Args: { _branch_id: string; _from: string; _to: string };
        Returns: Json;
      };
      save_expense: {
        Args: {
          _id: string;
          _branch_id: string;
          _spent_on: string;
          _category: string;
          _amount: number;
          _method: string;
          _note: string;
          _receipt_path: string | null;
        };
        Returns: undefined;
      };
      cancel_expense: { Args: { _id: string; _reason: string }; Returns: undefined };
      list_expenses: {
        Args: { _branch_id: string; _from: string; _to: string };
        Returns: Json;
      };
      loyalty_join_info: { Args: { _token: string }; Returns: Json };
      loyalty_login: {
        Args: { _token: string; _mobile: string; _pin: string };
        Returns: Json;
      };
      loyalty_set_pin: {
        Args: { _card: string; _pin: string };
        Returns: undefined;
      };
      loyalty_join: {
        Args: {
          _token: string;
          _card: string;
          _name: string;
          _mobile: string;
          _consent: boolean;
          _promo: boolean;
          _pin?: string;
        };
        Returns: undefined;
      };
      loyalty_card: { Args: { _card: string }; Returns: Json };
      loyalty_claim: { Args: { _card: string; _size_id: string }; Returns: undefined };
      loyalty_claim_cancel: { Args: { _card: string }; Returns: undefined };
      loyalty_claims_list: { Args: { _branch_id: string }; Returns: Json };
      loyalty_claim_accept: {
        Args: {
          _id: string;
          _order_id: string;
          _order_type: string;
          _table_no: string;
          _options?: Json;
        };
        Returns: undefined;
      };
      loyalty_claim_reject: { Args: { _id: string }; Returns: undefined };
      record_staff_meal: {
        Args: {
          _id: string;
          _branch_id: string;
          _kind: string;
          _who: string;
          _lines: Json;
          _amount: number;
          _method: string;
        };
        Returns: undefined;
      };
      staff_meal_options: { Args: { _branch_id: string }; Returns: Json };
      staff_meal_report: { Args: { _branch_id: string; _date: string }; Returns: Json };
      cancel_staff_meal: { Args: { _id: string }; Returns: undefined };
      set_staff_meal_limit: {
        Args: { _branch_id: string; _amount: number };
        Returns: undefined;
      };
      record_wastage: {
        Args: {
          _id: string;
          _branch_id: string;
          _kind: string;
          _reason: string;
          _note: string;
          _lines: Json;
          _photo_path: string;
        };
        Returns: undefined;
      };
      wastage_options: { Args: { _branch_id: string }; Returns: Json };
      wastage_report: { Args: { _branch_id: string; _date: string }; Returns: Json };
      cancel_wastage: { Args: { _id: string }; Returns: undefined };
      pos_day_check: { Args: { _branch_id: string; _date: string }; Returns: Json };
      save_pos_day_check: {
        Args: { _branch_id: string; _date: string; _lines: Json };
        Returns: undefined;
      };
      loyalty_leave: { Args: { _card: string }; Returns: undefined };
      loyalty_find: { Args: { _branch_id: string; _text: string }; Returns: Json };
      loyalty_order: { Args: { _order_id: string }; Returns: Json };
      loyalty_attach: {
        Args: { _order_id: string; _member_id: string | null };
        Returns: undefined;
      };
      restock_list: {
        Args: {
          _branch_id: string;
          _station: string;
        };
        Returns: Json;
      };
      restock_setup: {
        Args: {
          _branch_id: string;
        };
        Returns: Json;
      };
      restock_save: {
        Args: {
          _branch_id: string;
          _ingredient_id: string;
          _station: string;
          _minimum: number;
        };
        Returns: undefined;
      };
      dashboard_today: { Args: Record<string, never>; Returns: Json };
      pos_category_layout: { Args: { _branch_id: string }; Returns: Json };
      set_pos_category_layout: {
        Args: { _branch_id: string; _categories: Json };
        Returns: undefined;
      };
      set_pos_order_note: { Args: { _id: string; _note: string }; Returns: undefined };
      pos_offline_setup: { Args: { _branch_id: string }; Returns: Json };
      upload_offline_sale: { Args: { _sale: Json }; Returns: Json };
      pos_order_note: { Args: { _id: string }; Returns: Json };
      items_sold: { Args: { _from: string; _to: string }; Returns: Json };
      dashboard_data: {
        Args: {
          _from: string;
          _to: string;
          _top_from: string;
          _top_to: string;
        };
        Returns: Json;
      };
      loyalty_facebook: {
        Args: {
          _token: string;
        };
        Returns: string;
      };
      loyalty_save_facebook: {
        Args: {
          _branch_id: string;
          _url: string;
        };
        Returns: undefined;
      };
      loyalty_facebook_settings: {
        Args: {
          _branch_id: string;
        };
        Returns: Json;
      };
      loyalty_promos: {
        Args: {
          _card: string;
        };
        Returns: Json;
      };
      loyalty_push_key: {
        Args: {
          _card: string;
        };
        Returns: string;
      };
      loyalty_subscribe: {
        Args: {
          _card: string;
          _endpoint: string;
          _p256dh: string;
          _auth: string;
        };
        Returns: undefined;
      };
      loyalty_unsubscribe: {
        Args: {
          _card: string;
          _endpoint: string;
        };
        Returns: undefined;
      };
      loyalty_promo_admin: {
        Args: {
          _branch_id: string;
        };
        Returns: Json;
      };
      loyalty_save_promo: {
        Args: {
          _branch_id: string;
          _id: string;
          _title: string;
          _message: string;
          _photo: string;
          _ends_on: string;
        };
        Returns: undefined;
      };
      loyalty_remove_promo: {
        Args: {
          _branch_id: string;
          _id: string;
        };
        Returns: undefined;
      };
      loyalty_set_push_key: {
        Args: {
          _branch_id: string;
          _public: string;
          _private: string;
        };
        Returns: undefined;
      };
      loyalty_send_batch: {
        Args: {
          _branch_id: string;
          _promo_id: string;
          _after: string;
        };
        Returns: Json;
      };
      loyalty_push_done: {
        Args: {
          _branch_id: string;
          _promo_id: string;
          _gone: string[];
          _finished: boolean;
        };
        Returns: undefined;
      };
      loyalty_redeem: {
        Args: { _order_id: string; _member_id: string; _line_id: string };
        Returns: undefined;
      };
      loyalty_admin: { Args: { _branch_id: string }; Returns: Json };
      loyalty_save: {
        Args: {
          _branch_id: string;
          _on: boolean;
          _minimum: number;
          _needed: number;
          _reward_size_ids: string[];
        };
        Returns: string | null;
      };
      loyalty_reissue: { Args: { _branch_id: string; _member_id: string }; Returns: string };
      loyalty_remove: { Args: { _branch_id: string; _member_id: string }; Returns: undefined };
      list_bundle_choices: { Args: { _item_id: string }; Returns: Json };
      pos_payment_methods: { Args: { _branch_id: string }; Returns: Json };
      save_pos_payment_methods: {
        Args: { _branch_id: string; _methods: Json };
        Returns: undefined;
      };
      list_menu_options: { Args: { _item_id: string }; Returns: Json };
      save_menu_options: { Args: { _item_id: string; _options: Json }; Returns: undefined };
      list_employees: { Args: Record<PropertyKey, never>; Returns: Json };
      list_ingredient_costs: { Args: Record<PropertyKey, never>; Returns: Json };
      list_ingredients: { Args: Record<PropertyKey, never>; Returns: Json };
      list_menu: { Args: Record<PropertyKey, never>; Returns: Json };
      list_menu_costs: { Args: Record<PropertyKey, never>; Returns: Json };
      list_menu_prices: { Args: { _menu_item_id?: string }; Returns: Json };
      list_portion_checks: {
        Args: { _branch_id: string; _from: string; _to: string };
        Returns: Json;
      };
      list_production_batches: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      list_purchase_approvals: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      list_purchase_orders: { Args: Record<PropertyKey, never>; Returns: Json };
      list_purchase_prices: { Args: Record<PropertyKey, never>; Returns: Json };
      list_purchase_requests: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      list_purchasing_rules: { Args: Record<PropertyKey, never>; Returns: Json };
      list_recipe_approvals: { Args: Record<PropertyKey, never>; Returns: Json };
      list_recipes: { Args: Record<PropertyKey, never>; Returns: Json };
      list_stock_counts: { Args: Record<PropertyKey, never>; Returns: Json };
      list_stock_movements: {
        Args: {
          _before?: number;
          _branch_id?: string;
          _ingredient_id?: string;
          _limit?: number;
          _location_id?: string;
          _type?: Database["public"]["Enums"]["stock_movement_type"];
        };
        Returns: Json;
      };
      list_stock_receipts: { Args: Record<PropertyKey, never>; Returns: Json };
      list_stock_requests: { Args: Record<PropertyKey, never>; Returns: Json };
      list_supplier_bills: { Args: { _supplier_id?: string }; Returns: Json };
      list_supplier_payments: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      list_suppliers: { Args: Record<PropertyKey, never>; Returns: Json };
      log_change: {
        Args: {
          _after: Json;
          _before: Json;
          _branch_ids: string[];
          _entity: string;
          _extra?: Json;
          _id: string;
          _label: string;
        };
        Returns: undefined;
      };
      log_employee_change: {
        Args: {
          _action: string;
          _actor_id: string;
          _extra_branch_ids: string[];
          _new: Json;
          _old: Json;
          _user_id: string;
        };
        Returns: undefined;
      };
      log_stock_action: {
        Args: {
          _action: string;
          _branch_ids: string[];
          _entity: string;
          _entity_id: string;
          _label: string;
          _new: Json;
          _old: Json;
        };
        Returns: undefined;
      };
      manila_today: { Args: Record<PropertyKey, never>; Returns: string };
      menu_image_uploaded: {
        Args: { _path: string; _restaurant_id: string };
        Returns: boolean;
      };
      menu_item_snapshot: { Args: { _id: string }; Returns: Json };
      menu_item_usage: {
        Args: { _at?: string; _size_id: string; _takeout: boolean };
        Returns: {
          item_id: string;
          quantity: number;
          version_id: string;
        }[];
      };
      menu_price: {
        Args: { _branch_id: string; _size_id: string };
        Returns: number;
      };
      menu_price_snapshot: { Args: { _id: string }; Returns: Json };
      metric_factor: {
        Args: {
          _base: Database["public"]["Enums"]["stock_unit"];
          _unit: Database["public"]["Enums"]["stock_unit"];
        };
        Returns: number;
      };
      my_branch_ids: { Args: Record<PropertyKey, never>; Returns: string[] };
      my_restaurant_ids: { Args: Record<PropertyKey, never>; Returns: string[] };
      my_role: {
        Args: Record<PropertyKey, never>;
        Returns: Database["public"]["Enums"]["app_role"];
      };
      my_stock_location_ids: {
        Args: Record<PropertyKey, never>;
        Returns: string[];
      };
      next_document_number: { Args: { _kind: string }; Returns: number };
      pending_purchase_documents: {
        Args: Record<PropertyKey, never>;
        Returns: {
          amount: number;
          branch_id: string;
          id: string;
          kind: string;
          made_at: string;
          made_by: string;
          reference: string;
          reviewable: boolean;
          title: string;
        }[];
      };
      person_name: { Args: { _id: string }; Returns: string };
      portion_alerts: { Args: { _branch_id?: string }; Returns: Json };
      portion_snapshot: { Args: { _id: string }; Returns: Json };
      post_production: {
        Args: { _approved_by: string; _id: string; _note: string };
        Returns: undefined;
      };
      post_stock_movement: {
        Args: {
          _approved_by: string;
          _branch_id: string;
          _ingredient_id: string;
          _location_id: string;
          _quantity: number;
          _reason: string;
          _responsible_id: string;
          _reverses_id?: number;
          _source_key: string;
          _type: Database["public"]["Enums"]["stock_movement_type"];
          _unit: Database["public"]["Enums"]["stock_unit"];
          _unit_cost: number;
        };
        Returns: number;
      };
      post_stock_receipt: {
        Args: { _approved_by: string; _id: string; _note: string };
        Returns: undefined;
      };
      production_snapshot: { Args: { _id: string }; Returns: Json };
      purchase_cost_factor: {
        Args: {
          _branch_id: string;
          _subtotal: number;
          _tax: number;
          _total: number;
        };
        Returns: number;
      };
      purchase_line_text: {
        Args: {
          _name: string;
          _price: number;
          _quantity: number;
          _unit: Database["public"]["Enums"]["stock_unit"];
        };
        Returns: string;
      };
      purchase_order_makers: {
        Args: {
          _order: Omit<
            Database["public"]["Tables"]["purchase_orders"]["Row"],
            Database["public"]["Tables"]["purchase_orders"]["ComputedFields"]
          >;
        };
        Returns: string[];
      };
      purchase_order_snapshot: { Args: { _id: string }; Returns: Json };
      purchase_request_snapshot: { Args: { _id: string }; Returns: Json };
      purchase_tax: {
        Args: {
          _mode: Database["public"]["Enums"]["purchase_tax_mode"];
          _net: number;
          _rate: number;
        };
        Returns: number;
      };
      purchasing_overview: { Args: { _branch_id?: string }; Returns: Json };
      read_purchase_lines: {
        Args: { _branch_id: string; _lines: Json };
        Returns: {
          amount: number;
          factor: number;
          item_id: string;
          measure: Database["public"]["Enums"]["stock_unit"];
          price: number;
        }[];
      };
      receipt_payments: {
        Args: { _paid: boolean; _receipt_id: string };
        Returns: number;
      };
      recipe_loops: { Args: { _version_id: string }; Returns: boolean };
      recipe_snapshot: { Args: { _version_id: string }; Returns: Json };
      recipe_subject: { Args: { _recipe_id: string }; Returns: string };
      record_portion_check: {
        Args: {
          _actual: number;
          _branch_id: string;
          _id: string;
          _reason: string;
          _responsible_id: string;
          _size_id: string;
        };
        Returns: Json;
      };
      record_production: {
        Args: {
          _actual_quantity: number;
          _batches: number;
          _branch_id: string;
          _expiry_date: string;
          _id: string;
          _lines: Json;
          _location_id: string;
          _recipe_id: string;
          _remarks: string;
          _unit: Database["public"]["Enums"]["stock_unit"];
        };
        Returns: Json;
      };
      record_stock_receipt: {
        Args: {
          _discount: number;
          _document_date: string;
          _document_no: string;
          _document_path: string;
          _document_type: string;
          _id: string;
          _is_final: boolean;
          _lines: Json;
          _order_id: string;
          _remarks: string;
          _tax_mode: Database["public"]["Enums"]["purchase_tax_mode"];
        };
        Returns: Json;
      };
      register_employee: {
        Args: {
          _branch_ids: string[];
          _full_name: string;
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
          _username: string;
        };
        Returns: undefined;
      };
      check_pos_warning: {
        Args: { _id: number };
        Returns: undefined;
      };
      get_pos_order: {
        Args: { _id: string };
        Returns: Json;
      };
      pay_pos_order_parts: {
        Args: { _cardholders: Json; _expected_total: number; _order_id: string; _parts: Json };
        Returns: Json;
      };
      set_pos_discount: {
        Args: { _order_id: string; _pct: number; _reason: string };
        Returns: undefined;
      };
      set_pos_service_charge: {
        Args: { _branch_id: string; _pct: number };
        Returns: undefined;
      };
      split_pos_order: {
        Args: { _line_ids: string[]; _new_id: string; _order_id: string };
        Returns: string;
      };
      accept_pos_request: {
        Args: { _id: string };
        Returns: string;
      };
      reject_pos_request: {
        Args: { _id: string };
        Returns: undefined;
      };
      pos_requests_list: {
        Args: { _branch_id: string };
        Returns: Json;
      };
      merge_pos_orders: {
        Args: { _from: string; _into: string };
        Returns: undefined;
      };
      set_pos_sold_out: {
        Args: { _branch_id: string; _size_id: string; _sold_out: boolean };
        Returns: boolean;
      };
      get_pos_shift: {
        Args: { _branch_id: string };
        Returns: Json;
      };
      open_pos_shift: {
        Args: { _branch_id: string; _id: string; _opening: number };
        Returns: undefined;
      };
      add_pos_cash_out: {
        Args: {
          _amount: number;
          _id: string;
          _category?: string;
          _reason: string;
          _shift_id: string;
        };
        Returns: undefined;
      };
      close_pos_shift: {
        Args: { _counted: number; _id: string; _note: string; _seen_expected: number };
        Returns: undefined;
      };
      pos_daily_report: {
        Args: { _branch_id: string; _date: string };
        Returns: Json;
      };
      pos_export: {
        Args: { _branch_id: string; _from: string; _to: string };
        Returns: Json;
      };
      clock_staff: {
        Args: { _branch_id: string };
        Returns: Json;
      };
      set_attendance_staff: {
        Args: {
          _branch_id: string;
          _employee_id: string;
          _end: string;
          _pin: string;
          _start: string;
        };
        Returns: undefined;
      };
      clock_punch: {
        Args: {
          _branch_id: string;
          _employee_id: string;
          _id: string;
          _kind: string;
          _photo: string;
          _pin: string;
        };
        Returns: Json;
      };
      attendance_add: {
        Args: {
          _at: string;
          _branch_id: string;
          _employee_id: string;
          _id: string;
          _kind: string;
          _reason: string;
        };
        Returns: undefined;
      };
      attendance_fix: {
        Args: { _at: string; _id: string; _reason: string };
        Returns: undefined;
      };
      attendance_remove: {
        Args: { _id: string; _reason: string };
        Returns: undefined;
      };
      attendance_report: {
        Args: { _branch_id: string; _from: string; _to: string };
        Returns: Json;
      };
      attendance_photo: {
        Args: { _id: string };
        Returns: string;
      };
      attendance_approve: {
        Args: {
          _branch_id: string;
          _day: string;
          _early_out: boolean;
          _employee_id: string;
          _overtime: boolean;
        };
        Returns: undefined;
      };
      payroll_week: {
        Args: { _branch_id: string; _week_start: string };
        Returns: Json;
      };
      set_pay_rate: {
        Args: { _branch_id: string; _employee_id: string; _rate: number };
        Returns: undefined;
      };
      set_pay_settings: {
        Args: {
          _branch_id: string;
          _holiday_overtime: number;
          _night: number;
          _overtime: number;
          _regular: number;
          _special: number;
        };
        Returns: undefined;
      };
      set_pay_holiday: {
        Args: { _branch_id: string; _day: string; _kind: string };
        Returns: undefined;
      };
      pay_week: {
        Args: {
          _additions: number;
          _branch_id: string;
          _deductions: Json;
          _details: Json;
          _employee_id: string;
          _gross: number;
          _id: string;
          _week_start: string;
        };
        Returns: undefined;
      };
      void_payslip: {
        Args: { _id: string; _reason: string };
        Returns: undefined;
      };
      pos_floor: {
        Args: { _branch_id: string };
        Returns: Json;
      };
      add_pos_table: {
        Args: { _branch_id: string; _id: string; _name: string };
        Returns: undefined;
      };
      rename_pos_table: {
        Args: { _id: string; _name: string };
        Returns: undefined;
      };
      remove_pos_table: {
        Args: { _id: string };
        Returns: undefined;
      };
      book_pos_table: {
        Args: {
          _at: string;
          _guests: number;
          _id: string;
          _name: string;
          _note: string;
          _phone: string;
          _table_id: string;
        };
        Returns: undefined;
      };
      cancel_pos_booking: {
        Args: { _id: string };
        Returns: undefined;
      };
      seat_pos_booking: {
        Args: { _id: string };
        Returns: undefined;
      };
      pos_customer_left: {
        Args: { _branch_id: string; _table: string };
        Returns: undefined;
      };
      pos_setup: {
        Args: { _branch_id: string };
        Returns: Json;
      };
      set_pos_delivery: {
        Args: {
          _address: string;
          _name: string;
          _order_id: string;
          _phone: string;
          _rider: string;
        };
        Returns: undefined;
      };
      set_pos_qr: {
        Args: { _branch_id: string; _on: boolean };
        Returns: string;
      };
      public_menu: {
        Args: { _token: string };
        Returns: Json;
      };
      public_order: {
        Args: { _id: string; _lines: Json; _table_no: string; _token: string };
        Returns: undefined;
      };
      pay_pos_order: {
        Args: {
          _cardholders: Json;
          _expected_total: number;
          _method: string;
          _order_id: string;
          _received: number;
          _reference: string;
        };
        Returns: Json;
      };
      pos_manager_overview: {
        Args: { _branch_id: string };
        Returns: Json;
      };
      pos_menu: {
        Args: { _branch_id: string };
        Returns: Json;
      };
      kitchen_board: {
        Args: { _branch_id: string };
        Returns: Json;
      };
      kitchen_set_ready: {
        Args: { _branch_id: string; _line_ids: string[]; _ready: boolean };
        Returns: undefined;
      };
      list_category_stations: {
        Args: { _branch_id: string };
        Returns: Json;
      };
      set_category_station: {
        Args: { _category_id: string; _station: string };
        Returns: undefined;
      };
      pos_order_list: {
        Args: { _branch_id: string };
        Returns: Json;
      };
      quote_pos_order: {
        Args: { _cardholders: Json; _order_id: string };
        Returns: Json;
      };
      request_pos_cancel: {
        Args: { _id: string; _line_ids: string[]; _order_id: string; _reason: string };
        Returns: undefined;
      };
      review_pos_cancel: {
        Args: { _approve: boolean; _id: string; _note: string; _prepared: boolean };
        Returns: undefined;
      };
      save_pos_order: {
        Args: {
          _branch_id: string;
          _id: string;
          _lines: Json;
          _order_type: string;
          _remove: string[];
          _table_no: string;
        };
        Returns: Json;
      };
      send_pos_order: {
        Args: { _order_id: string };
        Returns: Json;
      };
      request_menu_prices: {
        Args: {
          _branch_id: string;
          _id: string;
          _menu_item_id: string;
          _prices: Json;
          _reason: string;
        };
        Returns: Json;
      };
      request_stock_reversal: {
        Args: { _id: string; _movement_id: number; _reason: string };
        Returns: Json;
      };
      request_supplier_payment: {
        Args: {
          _branch_id: string;
          _id: string;
          _lines: Json;
          _method_id: string;
          _note: string;
          _supplier_id: string;
        };
        Returns: Json;
      };
      require_active_supplier: {
        Args: { _branch_id: string; _supplier_id: string };
        Returns: {
          address: string | null;
          code: string;
          contact_person: string | null;
          created_at: string;
          id: string;
          is_active: boolean;
          name: string;
          payment_terms_days: number;
          phone: string | null;
          restaurant_id: string;
          updated_at: string;
        };
        SetofOptions: {
          from: "*";
          to: "suppliers";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      require_approval: {
        Args: {
          _amount: number;
          _branch_id: string;
          _made_by: string[];
          _purpose: Database["public"]["Enums"]["approval_purpose"];
        };
        Returns: undefined;
      };
      require_purchase_permission: {
        Args: { _branch_id: string; _module: string; _permission: string };
        Returns: undefined;
      };
      require_reason: { Args: { _reason: string }; Returns: string };
      require_restaurant_permission: {
        Args: { _module: string; _permission: string; _restaurant_id: string };
        Returns: undefined;
      };
      require_review: {
        Args: {
          _branch_id: string;
          _made_by: string;
          _module: string;
          _permission: string;
        };
        Returns: undefined;
      };
      require_stock_permission: {
        Args: { _branch_id: string; _permission: string };
        Returns: undefined;
      };
      restaurant_branches: {
        Args: { _restaurant_id: string };
        Returns: string[];
      };
      reverse_production: {
        Args: { _id: string; _reason: string };
        Returns: undefined;
      };
      reverse_stock_receipt: {
        Args: { _id: string; _reason: string };
        Returns: undefined;
      };
      reverse_supplier_payment: {
        Args: { _id: string; _reason: string };
        Returns: undefined;
      };
      review_menu_prices: {
        Args: { _approve: boolean; _id: string; _note: string };
        Returns: undefined;
      };
      review_production: {
        Args: { _approve: boolean; _id: string; _note: string };
        Returns: undefined;
      };
      review_purchase_order: {
        Args: { _approve: boolean; _id: string; _note: string };
        Returns: undefined;
      };
      review_purchase_request: {
        Args: { _approve: boolean; _id: string; _note: string };
        Returns: undefined;
      };
      review_recipe: {
        Args: { _approve: boolean; _note: string; _version_id: string };
        Returns: undefined;
      };
      review_stock_count: {
        Args: {
          _approve: boolean;
          _explanations: Json;
          _id: string;
          _note: string;
        };
        Returns: undefined;
      };
      review_stock_receipt: {
        Args: { _approve: boolean; _id: string; _note: string };
        Returns: undefined;
      };
      review_stock_request: {
        Args: { _approve: boolean; _id: string; _note: string };
        Returns: undefined;
      };
      review_supplier_payment: {
        Args: { _approve: boolean; _id: string; _note: string };
        Returns: undefined;
      };
      save_ingredient: {
        Args: {
          _base_unit: Database["public"]["Enums"]["stock_unit"];
          _branches: Json;
          _category: Database["public"]["Enums"]["ingredient_category"];
          _id: string;
          _name: string;
          _purchase_unit: Database["public"]["Enums"]["stock_unit"];
          _restaurant_id: string;
          _units_per_purchase: number;
        };
        Returns: undefined;
      };
      save_menu_category: {
        Args: {
          _id: string;
          _is_active: boolean;
          _name: string;
          _restaurant_id: string;
        };
        Returns: undefined;
      };
      save_menu_item: {
        Args: {
          _add_on_ids: string[];
          _branches: Json;
          _combo: Json;
          _details: Json;
          _id: string;
          _sizes: Json;
        };
        Returns: string;
      };
      save_payment_method: {
        Args: {
          _id: string;
          _is_active: boolean;
          _name: string;
          _needs_reference: boolean;
          _restaurant_id: string;
        };
        Returns: undefined;
      };
      save_purchase_order: {
        Args: {
          _discount: number;
          _expected_date: string;
          _id: string;
          _lines: Json;
          _payment_terms_days: number;
          _reason: string;
          _request_id: string;
          _supplier_id: string;
          _tax_mode: Database["public"]["Enums"]["purchase_tax_mode"];
        };
        Returns: Json;
      };
      save_purchase_request: {
        Args: {
          _branch_id: string;
          _id: string;
          _lines: Json;
          _reason: string;
          _required_date: string;
          _submit: boolean;
          _supplier_id: string;
        };
        Returns: Json;
      };
      save_purchasing_rules: {
        Args: {
          _limits: Json;
          _price_alert_pct: number;
          _price_tolerance_pct: number;
          _quantity_tolerance_pct: number;
          _restaurant_id: string;
        };
        Returns: undefined;
      };
      save_recipe: {
        Args: {
          _details: Json;
          _lines: Json;
          _recipe_id: string;
          _submit: boolean;
          _version_id: string;
        };
        Returns: Json;
      };
      save_stock_count: {
        Args: { _id: string; _lines: Json; _submit: boolean };
        Returns: undefined;
      };
      save_storage_location: {
        Args: { _branch_id: string; _id: string; _name: string };
        Returns: undefined;
      };
      save_supplier: {
        Args: {
          _address: string;
          _contact_person: string;
          _id: string;
          _ingredient_ids: string[];
          _name: string;
          _payment_terms_days: number;
          _phone: string;
          _restaurant_id: string;
        };
        Returns: undefined;
      };
      set_employee_active: {
        Args: { _is_active: boolean; _user_id: string };
        Returns: undefined;
      };
      set_ingredient_active: {
        Args: { _id: string; _is_active: boolean };
        Returns: undefined;
      };
      set_ingredient_cost: {
        Args: {
          _branch_id: string;
          _ingredient_id: string;
          _reason: string;
          _request_id: string;
          _unit: Database["public"]["Enums"]["stock_unit"];
          _unit_cost: number;
        };
        Returns: undefined;
      };
      set_menu_status: {
        Args: {
          _branch_id: string;
          _id: string;
          _status: Database["public"]["Enums"]["menu_status"];
        };
        Returns: undefined;
      };
      set_storage_location_active: {
        Args: { _id: string; _is_active: boolean };
        Returns: undefined;
      };
      set_supplier_active: {
        Args: { _id: string; _is_active: boolean };
        Returns: undefined;
      };
      size_label: { Args: { _size_id: string }; Returns: string };
      start_stock_count: {
        Args: {
          _branch_id: string;
          _count_date: string;
          _id: string;
          _is_blind: boolean;
          _location_id: string;
        };
        Returns: undefined;
      };
      stock_on_hand: {
        Args: { _ingredient_id: string; _location_id: string };
        Returns: number;
      };
      stock_receipt_snapshot: { Args: { _id: string }; Returns: Json };
      stock_request_details: { Args: { _id: string }; Returns: Json };
      submit_stock_request: {
        Args: {
          _branch_id: string;
          _id: string;
          _ingredient_id: string;
          _kind: Database["public"]["Enums"]["stock_request_kind"];
          _location_id: string;
          _quantity: number;
          _reason: string;
          _unit: Database["public"]["Enums"]["stock_unit"];
          _unit_cost: number;
        };
        Returns: Json;
      };
      supplier_payment_snapshot: { Args: { _id: string }; Returns: Json };
      supplier_snapshot: { Args: { _id: string }; Returns: Json };
      unit_factor: {
        Args: {
          _ingredient_id: string;
          _unit: Database["public"]["Enums"]["stock_unit"];
        };
        Returns: number;
      };
      update_employee: {
        Args: {
          _branch_ids: string[];
          _full_name: string;
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: undefined;
      };
      version_costs: {
        Args: { _branch_id: string; _version_id?: string };
        Returns: {
          estimated: boolean;
          food: number;
          missing: string[];
          packaging_dine_in: number;
          packaging_takeout: number;
          version_id: string;
        }[];
      };
      visible_employee_ids: {
        Args: Record<PropertyKey, never>;
        Returns: string[];
      };
      visible_issues: { Args: { _issues: Json }; Returns: Json };
      visible_stock: {
        Args: { _branch_id: string; _ingredient_id: string };
        Returns: number;
      };
      void_portion_check: {
        Args: { _id: string; _reason: string };
        Returns: undefined;
      };
      write_audit_log: {
        Args: {
          _action: string;
          _actor_id: string;
          _branch_ids: string[];
          _entity: string;
          _entity_id: string;
          _entity_label: string;
          _location: string;
          _new: Json;
          _old: Json;
          _restaurant_id: string;
        };
        Returns: undefined;
      };
    };
    Enums: {
      app_role:
        | "owner"
        | "administrator"
        | "manager"
        | "cashier"
        | "purchasing"
        | "inventory"
        | "kitchen"
        | "waiter";
      approval_purpose: "purchase" | "payment";
      ingredient_category:
        | "meat"
        | "seafood"
        | "vegetables"
        | "rice"
        | "dry_goods"
        | "spices"
        | "dairy_eggs"
        | "beverages"
        | "prepared"
        | "packaging"
        | "cleaning"
        | "other";
      item_condition: "good" | "near_expiry" | "damaged" | "spoiled" | "wrong_item";
      menu_item_kind: "dish" | "add_on" | "combo";
      menu_price_status: "pending" | "approved" | "rejected" | "cancelled";
      menu_status: "active" | "unavailable" | "inactive";
      production_rule: "difference" | "always" | "never";
      production_status: "pending" | "posted" | "rejected" | "reversed";
      purchase_order_status: "pending" | "approved" | "rejected" | "cancelled" | "completed";
      purchase_request_status: "draft" | "pending" | "approved" | "rejected" | "cancelled";
      purchase_tax_mode: "none" | "included" | "added";
      recipe_kind: "menu" | "batch";
      recipe_status: "draft" | "pending" | "approved" | "replaced" | "rejected" | "cancelled";
      review_status: "pending" | "approved" | "rejected";
      stock_count_status: "draft" | "submitted" | "approved" | "rejected" | "cancelled";
      stock_movement_type:
        | "opening_balance"
        | "adjustment"
        | "count_adjustment"
        | "receiving"
        | "production"
        | "transfer_in"
        | "transfer_out"
        | "consumption"
        | "wastage"
        | "cost_change"
        | "reversal";
      stock_receipt_status: "pending" | "posted" | "rejected" | "reversed";
      stock_request_kind: "opening_balance" | "adjustment" | "reversal";
      stock_unit: "kg" | "g" | "L" | "mL" | "pcs" | "pack" | "box" | "sack";
      supplier_payment_status:
        "pending" | "approved" | "paid" | "rejected" | "cancelled" | "reversed";
      tax_registration: "vat" | "non-vat";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: [
        "owner",
        "administrator",
        "manager",
        "cashier",
        "purchasing",
        "inventory",
        "kitchen",
        "waiter",
      ],
      approval_purpose: ["purchase", "payment"],
      ingredient_category: [
        "meat",
        "seafood",
        "vegetables",
        "rice",
        "dry_goods",
        "spices",
        "dairy_eggs",
        "beverages",
        "prepared",
        "packaging",
        "cleaning",
        "other",
      ],
      item_condition: ["good", "near_expiry", "damaged", "spoiled", "wrong_item"],
      menu_item_kind: ["dish", "add_on", "combo"],
      menu_price_status: ["pending", "approved", "rejected", "cancelled"],
      menu_status: ["active", "unavailable", "inactive"],
      production_rule: ["difference", "always", "never"],
      production_status: ["pending", "posted", "rejected", "reversed"],
      purchase_order_status: ["pending", "approved", "rejected", "cancelled", "completed"],
      purchase_request_status: ["draft", "pending", "approved", "rejected", "cancelled"],
      purchase_tax_mode: ["none", "included", "added"],
      recipe_kind: ["menu", "batch"],
      recipe_status: ["draft", "pending", "approved", "replaced", "rejected", "cancelled"],
      review_status: ["pending", "approved", "rejected"],
      stock_count_status: ["draft", "submitted", "approved", "rejected", "cancelled"],
      stock_movement_type: [
        "opening_balance",
        "adjustment",
        "count_adjustment",
        "receiving",
        "production",
        "transfer_in",
        "transfer_out",
        "consumption",
        "wastage",
        "cost_change",
        "reversal",
      ],
      stock_receipt_status: ["pending", "posted", "rejected", "reversed"],
      stock_request_kind: ["opening_balance", "adjustment", "reversal"],
      stock_unit: ["kg", "g", "L", "mL", "pcs", "pack", "box", "sack"],
      supplier_payment_status: ["pending", "approved", "paid", "rejected", "cancelled", "reversed"],
      tax_registration: ["vat", "non-vat"],
    },
  },
} as const;
