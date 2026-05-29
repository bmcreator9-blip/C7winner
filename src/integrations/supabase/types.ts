export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "13.0.5"
  }
  public: {
    Tables: {
      admin_casino_config: {
        Row: {
          ai_coach_enabled: boolean
          auto_approve_threshold: number
          did_presenter_id: string | null
          did_voice_id: string | null
          game_enabled_coinflip: boolean
          game_enabled_crash: boolean
          game_enabled_dice: boolean
          game_enabled_hilo: boolean
          game_enabled_keno: boolean
          game_enabled_limbo: boolean
          game_enabled_mines: boolean
          game_enabled_plinko: boolean
          game_enabled_wheel: boolean
          house_edge_coinflip: number
          house_edge_crash: number
          house_edge_dice: number
          house_edge_hilo: number
          house_edge_keno: number
          house_edge_limbo: number
          house_edge_mines: number
          house_edge_plinko: number
          house_edge_wheel: number
          id: string
          inr_usdt_rate: number
          maintenance_mode: boolean
          max_bet: number
          max_deposit: number
          max_withdrawal: number
          min_bet: number
          min_deposit: number
          min_withdrawal: number
          platform_tron_address: string | null
          platform_upi_id: string | null
          platform_wallet_address: string | null
          updated_at: string
          updated_by: string | null
          withdrawal_fee: number
        }
        Insert: {
          ai_coach_enabled?: boolean
          auto_approve_threshold?: number
          did_presenter_id?: string | null
          did_voice_id?: string | null
          game_enabled_coinflip?: boolean
          game_enabled_crash?: boolean
          game_enabled_dice?: boolean
          game_enabled_hilo?: boolean
          game_enabled_keno?: boolean
          game_enabled_limbo?: boolean
          game_enabled_mines?: boolean
          game_enabled_plinko?: boolean
          game_enabled_wheel?: boolean
          house_edge_coinflip?: number
          house_edge_crash?: number
          house_edge_dice?: number
          house_edge_hilo?: number
          house_edge_keno?: number
          house_edge_limbo?: number
          house_edge_mines?: number
          house_edge_plinko?: number
          house_edge_wheel?: number
          id?: string
          inr_usdt_rate?: number
          maintenance_mode?: boolean
          max_bet?: number
          max_deposit?: number
          max_withdrawal?: number
          min_bet?: number
          min_deposit?: number
          min_withdrawal?: number
          platform_tron_address?: string | null
          platform_upi_id?: string | null
          platform_wallet_address?: string | null
          updated_at?: string
          updated_by?: string | null
          withdrawal_fee?: number
        }
        Update: {
          ai_coach_enabled?: boolean
          auto_approve_threshold?: number
          did_presenter_id?: string | null
          did_voice_id?: string | null
          game_enabled_coinflip?: boolean
          game_enabled_crash?: boolean
          game_enabled_dice?: boolean
          game_enabled_hilo?: boolean
          game_enabled_keno?: boolean
          game_enabled_limbo?: boolean
          game_enabled_mines?: boolean
          game_enabled_plinko?: boolean
          game_enabled_wheel?: boolean
          house_edge_coinflip?: number
          house_edge_crash?: number
          house_edge_dice?: number
          house_edge_hilo?: number
          house_edge_keno?: number
          house_edge_limbo?: number
          house_edge_mines?: number
          house_edge_plinko?: number
          house_edge_wheel?: number
          id?: string
          inr_usdt_rate?: number
          maintenance_mode?: boolean
          max_bet?: number
          max_deposit?: number
          max_withdrawal?: number
          min_bet?: number
          min_deposit?: number
          min_withdrawal?: number
          platform_tron_address?: string | null
          platform_upi_id?: string | null
          platform_wallet_address?: string | null
          updated_at?: string
          updated_by?: string | null
          withdrawal_fee?: number
        }
        Relationships: []
      }
      admin_financial_actions: {
        Row: {
          action: string
          admin_id: string
          after_state: Json | null
          before_state: Json | null
          created_at: string
          id: string
          ip: string | null
          reason: string | null
          target_ref: string | null
          target_user_id: string | null
          user_agent: string | null
        }
        Insert: {
          action: string
          admin_id: string
          after_state?: Json | null
          before_state?: Json | null
          created_at?: string
          id?: string
          ip?: string | null
          reason?: string | null
          target_ref?: string | null
          target_user_id?: string | null
          user_agent?: string | null
        }
        Update: {
          action?: string
          admin_id?: string
          after_state?: Json | null
          before_state?: Json | null
          created_at?: string
          id?: string
          ip?: string | null
          reason?: string | null
          target_ref?: string | null
          target_user_id?: string | null
          user_agent?: string | null
        }
        Relationships: []
      }
      admin_login_attempts: {
        Row: {
          attempted_at: string
          id: string
          ip_address: string | null
          success: boolean
          user_id: string
        }
        Insert: {
          attempted_at?: string
          id?: string
          ip_address?: string | null
          success?: boolean
          user_id: string
        }
        Update: {
          attempted_at?: string
          id?: string
          ip_address?: string | null
          success?: boolean
          user_id?: string
        }
        Relationships: []
      }
      admin_pin_credentials: {
        Row: {
          created_at: string
          id: string
          pin_hash: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          pin_hash?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          pin_hash?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      admin_pin_sessions: {
        Row: {
          created_at: string
          expires_at: string
          token: string
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at?: string
          token?: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          token?: string
          user_id?: string
        }
        Relationships: []
      }
      ai_audit_log: {
        Row: {
          caller_fn: string
          completion_tokens: number | null
          created_at: string
          error: string | null
          fallback_used: boolean
          id: number
          latency_ms: number
          model: string
          prompt_tokens: number | null
          provider: string
          request_id: string | null
          status: number
          total_tokens: number | null
          user_id: string | null
        }
        Insert: {
          caller_fn: string
          completion_tokens?: number | null
          created_at?: string
          error?: string | null
          fallback_used?: boolean
          id?: number
          latency_ms: number
          model: string
          prompt_tokens?: number | null
          provider: string
          request_id?: string | null
          status: number
          total_tokens?: number | null
          user_id?: string | null
        }
        Update: {
          caller_fn?: string
          completion_tokens?: number | null
          created_at?: string
          error?: string | null
          fallback_used?: boolean
          id?: number
          latency_ms?: number
          model?: string
          prompt_tokens?: number | null
          provider?: string
          request_id?: string | null
          status?: number
          total_tokens?: number | null
          user_id?: string | null
        }
        Relationships: []
      }
      anomaly_events: {
        Row: {
          action_taken: string | null
          created_at: string
          evidence: Json
          id: string
          rule: string
          scope: string | null
          severity: string
        }
        Insert: {
          action_taken?: string | null
          created_at?: string
          evidence?: Json
          id?: string
          rule: string
          scope?: string | null
          severity: string
        }
        Update: {
          action_taken?: string | null
          created_at?: string
          evidence?: Json
          id?: string
          rule?: string
          scope?: string | null
          severity?: string
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          amount: number | null
          created_at: string | null
          event_details: Json | null
          event_type: string
          id: string
          ip_address: string | null
          source: string | null
          status: string | null
          user_agent: string | null
          user_id: string | null
        }
        Insert: {
          amount?: number | null
          created_at?: string | null
          event_details?: Json | null
          event_type: string
          id?: string
          ip_address?: string | null
          source?: string | null
          status?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Update: {
          amount?: number | null
          created_at?: string | null
          event_details?: Json | null
          event_type?: string
          id?: string
          ip_address?: string | null
          source?: string | null
          status?: string | null
          user_agent?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      bank_accounts: {
        Row: {
          account_holder_name: string
          account_number: string
          account_type: string
          bank_name: string
          country_code: string | null
          created_at: string | null
          currency: string
          forex_broker_account: string | null
          forex_broker_name: string | null
          iban: string | null
          id: string
          is_primary: boolean | null
          is_verified: boolean | null
          method_type: string
          moneygram_ref: string | null
          neteller_email: string | null
          paypal_email: string | null
          perfect_money_account: string | null
          routing_number: string | null
          skrill_email: string | null
          swift_code: string | null
          updated_at: string | null
          user_id: string
          wechat_id: string | null
          western_union_mtcn: string | null
          wise_email: string | null
        }
        Insert: {
          account_holder_name: string
          account_number: string
          account_type?: string
          bank_name: string
          country_code?: string | null
          created_at?: string | null
          currency?: string
          forex_broker_account?: string | null
          forex_broker_name?: string | null
          iban?: string | null
          id?: string
          is_primary?: boolean | null
          is_verified?: boolean | null
          method_type?: string
          moneygram_ref?: string | null
          neteller_email?: string | null
          paypal_email?: string | null
          perfect_money_account?: string | null
          routing_number?: string | null
          skrill_email?: string | null
          swift_code?: string | null
          updated_at?: string | null
          user_id: string
          wechat_id?: string | null
          western_union_mtcn?: string | null
          wise_email?: string | null
        }
        Update: {
          account_holder_name?: string
          account_number?: string
          account_type?: string
          bank_name?: string
          country_code?: string | null
          created_at?: string | null
          currency?: string
          forex_broker_account?: string | null
          forex_broker_name?: string | null
          iban?: string | null
          id?: string
          is_primary?: boolean | null
          is_verified?: boolean | null
          method_type?: string
          moneygram_ref?: string | null
          neteller_email?: string | null
          paypal_email?: string | null
          perfect_money_account?: string | null
          routing_number?: string | null
          skrill_email?: string | null
          swift_code?: string | null
          updated_at?: string | null
          user_id?: string
          wechat_id?: string | null
          western_union_mtcn?: string | null
          wise_email?: string | null
        }
        Relationships: []
      }
      blog_posts: {
        Row: {
          author_id: string | null
          category: string
          content: string | null
          cover_image_url: string | null
          created_at: string
          excerpt: string | null
          id: string
          published_at: string | null
          slug: string
          status: string
          title: string
          updated_at: string
        }
        Insert: {
          author_id?: string | null
          category?: string
          content?: string | null
          cover_image_url?: string | null
          created_at?: string
          excerpt?: string | null
          id?: string
          published_at?: string | null
          slug: string
          status?: string
          title: string
          updated_at?: string
        }
        Update: {
          author_id?: string | null
          category?: string
          content?: string | null
          cover_image_url?: string | null
          created_at?: string
          excerpt?: string | null
          id?: string
          published_at?: string | null
          slug?: string
          status?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      bonus_campaigns: {
        Row: {
          amount: number
          claimed_count: number
          created_at: string
          expiry: string | null
          id: string
          is_active: boolean
          max_users: number
          name: string
          total_given: number
          wagering_req: number
        }
        Insert: {
          amount?: number
          claimed_count?: number
          created_at?: string
          expiry?: string | null
          id?: string
          is_active?: boolean
          max_users?: number
          name: string
          total_given?: number
          wagering_req?: number
        }
        Update: {
          amount?: number
          claimed_count?: number
          created_at?: string
          expiry?: string | null
          id?: string
          is_active?: boolean
          max_users?: number
          name?: string
          total_given?: number
          wagering_req?: number
        }
        Relationships: []
      }
      bonus_claims: {
        Row: {
          amount: number
          campaign_id: string
          claimed_at: string
          completed_at: string | null
          id: string
          status: string
          user_id: string
          wagered_so_far: number
          wagering_req: number
        }
        Insert: {
          amount: number
          campaign_id: string
          claimed_at?: string
          completed_at?: string | null
          id?: string
          status?: string
          user_id: string
          wagered_so_far?: number
          wagering_req: number
        }
        Update: {
          amount?: number
          campaign_id?: string
          claimed_at?: string
          completed_at?: string | null
          id?: string
          status?: string
          user_id?: string
          wagered_so_far?: number
          wagering_req?: number
        }
        Relationships: [
          {
            foreignKeyName: "bonus_claims_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "bonus_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      c7_cards_games: {
        Row: {
          bet_amount: number
          client_seed: string
          created_at: string
          id: string
          idempotency_key: string
          nonce: number
          payout: number
          server_seed: string
          server_seed_hashed: string
          settled_at: string | null
          state: Json
          status: string
          user_id: string
          winner_seat: number | null
        }
        Insert: {
          bet_amount: number
          client_seed: string
          created_at?: string
          id?: string
          idempotency_key: string
          nonce?: number
          payout?: number
          server_seed: string
          server_seed_hashed: string
          settled_at?: string | null
          state: Json
          status?: string
          user_id: string
          winner_seat?: number | null
        }
        Update: {
          bet_amount?: number
          client_seed?: string
          created_at?: string
          id?: string
          idempotency_key?: string
          nonce?: number
          payout?: number
          server_seed?: string
          server_seed_hashed?: string
          settled_at?: string | null
          state?: Json
          status?: string
          user_id?: string
          winner_seat?: number | null
        }
        Relationships: []
      }
      casino_bets: {
        Row: {
          bet_amount: number
          created_at: string | null
          game_type: string
          id: string
          is_win: boolean | null
          multiplier: number | null
          payout: number | null
          profit: number | null
          result: Json | null
          session_id: string
          tx_code: string
          user_id: string
        }
        Insert: {
          bet_amount: number
          created_at?: string | null
          game_type: string
          id?: string
          is_win?: boolean | null
          multiplier?: number | null
          payout?: number | null
          profit?: number | null
          result?: Json | null
          session_id: string
          tx_code?: string
          user_id: string
        }
        Update: {
          bet_amount?: number
          created_at?: string | null
          game_type?: string
          id?: string
          is_win?: boolean | null
          multiplier?: number | null
          payout?: number | null
          profit?: number | null
          result?: Json | null
          session_id?: string
          tx_code?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "casino_bets_session_id_fkey"
            columns: ["session_id"]
            isOneToOne: true
            referencedRelation: "game_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      casino_settings: {
        Row: {
          created_at: string
          daily_deposit_limit: number | null
          daily_loss_limit: number | null
          self_excluded_until: string | null
          session_time_limit: number | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          daily_deposit_limit?: number | null
          daily_loss_limit?: number | null
          self_excluded_until?: string | null
          session_time_limit?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          daily_deposit_limit?: number | null
          daily_loss_limit?: number | null
          self_excluded_until?: string | null
          session_time_limit?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      casino_transactions: {
        Row: {
          amount: number
          balance_after: number | null
          balance_before: number | null
          chain_seq: number | null
          created_at: string | null
          currency: string | null
          description: string | null
          engine: string
          game_type: string | null
          id: string
          idempotency_key: string | null
          prev_hash: string | null
          reference_id: string | null
          row_hash: string | null
          tx_code: string
          type: string
          user_id: string
        }
        Insert: {
          amount: number
          balance_after?: number | null
          balance_before?: number | null
          chain_seq?: number | null
          created_at?: string | null
          currency?: string | null
          description?: string | null
          engine?: string
          game_type?: string | null
          id?: string
          idempotency_key?: string | null
          prev_hash?: string | null
          reference_id?: string | null
          row_hash?: string | null
          tx_code?: string
          type: string
          user_id: string
        }
        Update: {
          amount?: number
          balance_after?: number | null
          balance_before?: number | null
          chain_seq?: number | null
          created_at?: string | null
          currency?: string | null
          description?: string | null
          engine?: string
          game_type?: string | null
          id?: string
          idempotency_key?: string | null
          prev_hash?: string | null
          reference_id?: string | null
          row_hash?: string | null
          tx_code?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      casino_wallets: {
        Row: {
          balance: number
          created_at: string | null
          currency: string
          id: string
          locked_balance: number
          quarantine: boolean
          quarantine_reason: string | null
          quarantined_at: string | null
          total_deposited: number | null
          total_wagered: number | null
          total_withdrawn: number | null
          total_won: number | null
          updated_at: string | null
          user_id: string
        }
        Insert: {
          balance?: number
          created_at?: string | null
          currency?: string
          id?: string
          locked_balance?: number
          quarantine?: boolean
          quarantine_reason?: string | null
          quarantined_at?: string | null
          total_deposited?: number | null
          total_wagered?: number | null
          total_withdrawn?: number | null
          total_won?: number | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          balance?: number
          created_at?: string | null
          currency?: string
          id?: string
          locked_balance?: number
          quarantine?: boolean
          quarantine_reason?: string | null
          quarantined_at?: string | null
          total_deposited?: number | null
          total_wagered?: number | null
          total_withdrawn?: number | null
          total_won?: number | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      ccavenue_orders: {
        Row: {
          amount: number
          created_at: string
          currency: string
          id: string
          order_id: string
          processed_at: string | null
          response_data: Json | null
          status: string
          tracking_id: string | null
          user_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          currency?: string
          id?: string
          order_id: string
          processed_at?: string | null
          response_data?: Json | null
          status?: string
          tracking_id?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          currency?: string
          id?: string
          order_id?: string
          processed_at?: string | null
          response_data?: Json | null
          status?: string
          tracking_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      chat_messages: {
        Row: {
          created_at: string
          id: string
          message: string
          user_id: string
          username: string
        }
        Insert: {
          created_at?: string
          id?: string
          message: string
          user_id: string
          username: string
        }
        Update: {
          created_at?: string
          id?: string
          message?: string
          user_id?: string
          username?: string
        }
        Relationships: []
      }
      containment_thresholds: {
        Row: {
          key: string
          notes: string | null
          updated_at: string
          updated_by: string | null
          value: number
        }
        Insert: {
          key: string
          notes?: string | null
          updated_at?: string
          updated_by?: string | null
          value: number
        }
        Update: {
          key?: string
          notes?: string | null
          updated_at?: string
          updated_by?: string | null
          value?: number
        }
        Relationships: []
      }
      convergence_diffs: {
        Row: {
          acknowledged: boolean
          acknowledged_at: string | null
          acknowledged_note: string | null
          actual: number | null
          details: Json | null
          detected_at: string
          diff: number | null
          entity_ref: string | null
          expected: number | null
          id: number
          reconcile_run_id: number | null
          resolved_at: string | null
          rule_name: string
          severity: string
          user_id: string | null
        }
        Insert: {
          acknowledged?: boolean
          acknowledged_at?: string | null
          acknowledged_note?: string | null
          actual?: number | null
          details?: Json | null
          detected_at?: string
          diff?: number | null
          entity_ref?: string | null
          expected?: number | null
          id?: number
          reconcile_run_id?: number | null
          resolved_at?: string | null
          rule_name: string
          severity: string
          user_id?: string | null
        }
        Update: {
          acknowledged?: boolean
          acknowledged_at?: string | null
          acknowledged_note?: string | null
          actual?: number | null
          details?: Json | null
          detected_at?: string
          diff?: number | null
          entity_ref?: string | null
          expected?: number | null
          id?: number
          reconcile_run_id?: number | null
          resolved_at?: string | null
          rule_name?: string
          severity?: string
          user_id?: string | null
        }
        Relationships: []
      }
      crash_bets: {
        Row: {
          auto_cashout: number | null
          bet_amount: number
          cashout_at: number | null
          created_at: string | null
          id: string
          payout: number | null
          round_id: string
          status: string | null
          user_id: string
        }
        Insert: {
          auto_cashout?: number | null
          bet_amount: number
          cashout_at?: number | null
          created_at?: string | null
          id?: string
          payout?: number | null
          round_id: string
          status?: string | null
          user_id: string
        }
        Update: {
          auto_cashout?: number | null
          bet_amount?: number
          cashout_at?: number | null
          created_at?: string | null
          id?: string
          payout?: number | null
          round_id?: string
          status?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "crash_bets_round_id_fkey"
            columns: ["round_id"]
            isOneToOne: false
            referencedRelation: "crash_rounds"
            referencedColumns: ["id"]
          },
        ]
      }
      crash_rounds: {
        Row: {
          crash_point: number
          crashed_at: string | null
          created_at: string | null
          id: string
          round_number: number
          server_seed: string
          server_seed_hash: string
          started_at: string | null
          status: string
        }
        Insert: {
          crash_point: number
          crashed_at?: string | null
          created_at?: string | null
          id?: string
          round_number?: number
          server_seed: string
          server_seed_hash: string
          started_at?: string | null
          status?: string
        }
        Update: {
          crash_point?: number
          crashed_at?: string | null
          created_at?: string | null
          id?: string
          round_number?: number
          server_seed?: string
          server_seed_hash?: string
          started_at?: string | null
          status?: string
        }
        Relationships: []
      }
      crypto_deposits: {
        Row: {
          amount: number | null
          chain: string
          confirmed_at: string | null
          created_at: string
          credited_at: string | null
          deposit_address: string
          id: string
          status: string
          tx_code: string
          tx_hash: string | null
          user_id: string
        }
        Insert: {
          amount?: number | null
          chain: string
          confirmed_at?: string | null
          created_at?: string
          credited_at?: string | null
          deposit_address: string
          id?: string
          status?: string
          tx_code?: string
          tx_hash?: string | null
          user_id: string
        }
        Update: {
          amount?: number | null
          chain?: string
          confirmed_at?: string | null
          created_at?: string
          credited_at?: string | null
          deposit_address?: string
          id?: string
          status?: string
          tx_code?: string
          tx_hash?: string | null
          user_id?: string
        }
        Relationships: []
      }
      crypto_withdrawals: {
        Row: {
          amount: number
          chain: string
          created_at: string
          fee: number
          id: string
          idempotency_key: string | null
          net_amount: number | null
          processed_at: string | null
          review_note: string | null
          reviewed_by: string | null
          status: string
          to_address: string
          tx_code: string
          tx_hash: string | null
          user_id: string
        }
        Insert: {
          amount: number
          chain: string
          created_at?: string
          fee?: number
          id?: string
          idempotency_key?: string | null
          net_amount?: number | null
          processed_at?: string | null
          review_note?: string | null
          reviewed_by?: string | null
          status?: string
          to_address: string
          tx_code?: string
          tx_hash?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          chain?: string
          created_at?: string
          fee?: number
          id?: string
          idempotency_key?: string | null
          net_amount?: number | null
          processed_at?: string | null
          review_note?: string | null
          reviewed_by?: string | null
          status?: string
          to_address?: string
          tx_code?: string
          tx_hash?: string | null
          user_id?: string
        }
        Relationships: []
      }
      daily_bonus_claims: {
        Row: {
          amount: number
          claim_date: string
          claimed_at: string
          id: string
          streak_day: number
          user_id: string
        }
        Insert: {
          amount: number
          claim_date?: string
          claimed_at?: string
          id?: string
          streak_day?: number
          user_id: string
        }
        Update: {
          amount?: number
          claim_date?: string
          claimed_at?: string
          id?: string
          streak_day?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "daily_bonus_claims_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      deposit_monitors: {
        Row: {
          amount: number | null
          chain: string
          confirmations: number
          created_at: string
          credited_at: string | null
          deposit_address: string | null
          id: string
          required_confirmations: number
          status: string
          tx_hash: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          amount?: number | null
          chain: string
          confirmations?: number
          created_at?: string
          credited_at?: string | null
          deposit_address?: string | null
          id?: string
          required_confirmations?: number
          status?: string
          tx_hash?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          amount?: number | null
          chain?: string
          confirmations?: number
          created_at?: string
          credited_at?: string | null
          deposit_address?: string | null
          id?: string
          required_confirmations?: number
          status?: string
          tx_hash?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      deposit_scan_state: {
        Row: {
          chain: string
          last_scanned_block: number
          updated_at: string
        }
        Insert: {
          chain: string
          last_scanned_block?: number
          updated_at?: string
        }
        Update: {
          chain?: string
          last_scanned_block?: number
          updated_at?: string
        }
        Relationships: []
      }
      dual_path_log: {
        Row: {
          created_at: string
          details: Json | null
          duration_ms: number | null
          engine: string
          error_code: string | null
          id: number
          payload_hash: string | null
          request_id: string | null
          route: string
          status: string
          user_id: string | null
        }
        Insert: {
          created_at?: string
          details?: Json | null
          duration_ms?: number | null
          engine: string
          error_code?: string | null
          id?: number
          payload_hash?: string | null
          request_id?: string | null
          route: string
          status: string
          user_id?: string | null
        }
        Update: {
          created_at?: string
          details?: Json | null
          duration_ms?: number | null
          engine?: string
          error_code?: string | null
          id?: number
          payload_hash?: string | null
          request_id?: string | null
          route?: string
          status?: string
          user_id?: string | null
        }
        Relationships: []
      }
      email_otps: {
        Row: {
          attempts: number
          code_hash: string
          consumed_at: string | null
          created_at: string
          email: string
          expires_at: string
          id: string
        }
        Insert: {
          attempts?: number
          code_hash: string
          consumed_at?: string | null
          created_at?: string
          email: string
          expires_at: string
          id?: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          consumed_at?: string | null
          created_at?: string
          email?: string
          expires_at?: string
          id?: string
        }
        Relationships: []
      }
      email_send_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          message_id: string | null
          metadata: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email?: string
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      engine_circuit_breakers: {
        Row: {
          auto_reset_at: string | null
          metadata: Json
          reason: string | null
          scope: string
          state: string
          tripped_at: string | null
          tripped_by: string | null
          updated_at: string
        }
        Insert: {
          auto_reset_at?: string | null
          metadata?: Json
          reason?: string | null
          scope: string
          state?: string
          tripped_at?: string | null
          tripped_by?: string | null
          updated_at?: string
        }
        Update: {
          auto_reset_at?: string | null
          metadata?: Json
          reason?: string | null
          scope?: string
          state?: string
          tripped_at?: string | null
          tripped_by?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      fair_seeds: {
        Row: {
          client_seed: string
          created_at: string | null
          id: string
          is_active: boolean | null
          nonce: number
          revealed_at: string | null
          server_seed: string
          server_seed_hash: string
          user_id: string
        }
        Insert: {
          client_seed?: string
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          nonce?: number
          revealed_at?: string | null
          server_seed: string
          server_seed_hash: string
          user_id: string
        }
        Update: {
          client_seed?: string
          created_at?: string | null
          id?: string
          is_active?: boolean | null
          nonce?: number
          revealed_at?: string | null
          server_seed?: string
          server_seed_hash?: string
          user_id?: string
        }
        Relationships: []
      }
      fiat_deposits: {
        Row: {
          amount_inr: number
          created_at: string
          credited_amount: number
          credited_at: string | null
          currency: string
          id: string
          notes: Json | null
          provider: string
          provider_order_id: string
          provider_payment_id: string | null
          provider_signature: string | null
          receipt: string | null
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          amount_inr: number
          created_at?: string
          credited_amount?: number
          credited_at?: string | null
          currency?: string
          id?: string
          notes?: Json | null
          provider?: string
          provider_order_id: string
          provider_payment_id?: string | null
          provider_signature?: string | null
          receipt?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_inr?: number
          created_at?: string
          credited_amount?: number
          credited_at?: string | null
          currency?: string
          id?: string
          notes?: Json | null
          provider?: string
          provider_order_id?: string
          provider_payment_id?: string | null
          provider_signature?: string | null
          receipt?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      fiat_topups: {
        Row: {
          amount_usd: number
          bonus_amount: number
          bonus_credited_at: string | null
          bonus_percent: number
          created_at: string
          credited_at: string | null
          id: string
          pack_id: string | null
          provider: string
          status: string
          stripe_session_id: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          amount_usd: number
          bonus_amount?: number
          bonus_credited_at?: string | null
          bonus_percent?: number
          created_at?: string
          credited_at?: string | null
          id?: string
          pack_id?: string | null
          provider?: string
          status?: string
          stripe_session_id?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_usd?: number
          bonus_amount?: number
          bonus_credited_at?: string | null
          bonus_percent?: number
          created_at?: string
          credited_at?: string | null
          id?: string
          pack_id?: string | null
          provider?: string
          status?: string
          stripe_session_id?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      game_sessions: {
        Row: {
          bet_amount: number
          client_seed: string
          completed_at: string | null
          created_at: string | null
          currency: string
          game_data: Json | null
          game_type: string
          id: string
          multiplier: number | null
          nonce: number
          payout: number | null
          profit: number | null
          server_seed: string
          server_seed_hash: string
          status: string
          user_id: string
        }
        Insert: {
          bet_amount: number
          client_seed?: string
          completed_at?: string | null
          created_at?: string | null
          currency?: string
          game_data?: Json | null
          game_type: string
          id?: string
          multiplier?: number | null
          nonce?: number
          payout?: number | null
          profit?: number | null
          server_seed: string
          server_seed_hash: string
          status?: string
          user_id: string
        }
        Update: {
          bet_amount?: number
          client_seed?: string
          completed_at?: string | null
          created_at?: string | null
          currency?: string
          game_data?: Json | null
          game_type?: string
          id?: string
          multiplier?: number | null
          nonce?: number
          payout?: number | null
          profit?: number | null
          server_seed?: string
          server_seed_hash?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      geo_settings: {
        Row: {
          country_code: string
          country_name: string
          created_at: string
          currency: string
          id: string
          is_blocked: boolean
          language: string
        }
        Insert: {
          country_code: string
          country_name: string
          created_at?: string
          currency?: string
          id?: string
          is_blocked?: boolean
          language?: string
        }
        Update: {
          country_code?: string
          country_name?: string
          created_at?: string
          currency?: string
          id?: string
          is_blocked?: boolean
          language?: string
        }
        Relationships: []
      }
      idempotency_keys: {
        Row: {
          created_at: string
          endpoint: string
          id: string
          key: string
          response: Json
          status_code: number
          user_id: string
        }
        Insert: {
          created_at?: string
          endpoint: string
          id?: string
          key: string
          response?: Json
          status_code?: number
          user_id: string
        }
        Update: {
          created_at?: string
          endpoint?: string
          id?: string
          key?: string
          response?: Json
          status_code?: number
          user_id?: string
        }
        Relationships: []
      }
      ip_blocklist: {
        Row: {
          blocked_by: string | null
          created_at: string
          expires_at: string | null
          id: string
          ip_address: string
          reason: string | null
        }
        Insert: {
          blocked_by?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          ip_address: string
          reason?: string | null
        }
        Update: {
          blocked_by?: string | null
          created_at?: string
          expires_at?: string | null
          id?: string
          ip_address?: string
          reason?: string | null
        }
        Relationships: []
      }
      jackpot_wins: {
        Row: {
          amount: number
          created_at: string
          game_type: string
          id: string
          tier: string
          user_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          game_type: string
          id?: string
          tier: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          game_type?: string
          id?: string
          tier?: string
          user_id?: string
        }
        Relationships: []
      }
      jackpots: {
        Row: {
          amount: number
          contribution_rate: number
          id: string
          label: string
          updated_at: string
        }
        Insert: {
          amount?: number
          contribution_rate?: number
          id: string
          label: string
          updated_at?: string
        }
        Update: {
          amount?: number
          contribution_rate?: number
          id?: string
          label?: string
          updated_at?: string
        }
        Relationships: []
      }
      jvc_investments: {
        Row: {
          amount: number
          id: string
          invested_at: string | null
          pool_id: string
          shares: number
          user_id: string
        }
        Insert: {
          amount: number
          id?: string
          invested_at?: string | null
          pool_id: string
          shares: number
          user_id: string
        }
        Update: {
          amount?: number
          id?: string
          invested_at?: string | null
          pool_id?: string
          shares?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "jvc_investments_pool_id_fkey"
            columns: ["pool_id"]
            isOneToOne: false
            referencedRelation: "jvc_pools"
            referencedColumns: ["id"]
          },
        ]
      }
      jvc_pools: {
        Row: {
          apy: number
          created_at: string | null
          description: string | null
          id: string
          min_investment: number | null
          name: string
          participants: number | null
          status: string
          total_value: number
        }
        Insert: {
          apy: number
          created_at?: string | null
          description?: string | null
          id?: string
          min_investment?: number | null
          name: string
          participants?: number | null
          status?: string
          total_value: number
        }
        Update: {
          apy?: number
          created_at?: string | null
          description?: string | null
          id?: string
          min_investment?: number | null
          name?: string
          participants?: number | null
          status?: string
          total_value?: number
        }
        Relationships: []
      }
      kyc_submissions: {
        Row: {
          country: string
          date_of_birth: string
          document_back_path: string | null
          document_front_path: string | null
          document_number: string
          document_type: string
          full_name: string
          id: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          selfie_path: string | null
          status: string
          submitted_at: string
          user_id: string
        }
        Insert: {
          country: string
          date_of_birth: string
          document_back_path?: string | null
          document_front_path?: string | null
          document_number: string
          document_type: string
          full_name: string
          id?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          selfie_path?: string | null
          status?: string
          submitted_at?: string
          user_id: string
        }
        Update: {
          country?: string
          date_of_birth?: string
          document_back_path?: string | null
          document_front_path?: string | null
          document_number?: string
          document_type?: string
          full_name?: string
          id?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          selfie_path?: string | null
          status?: string
          submitted_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ledger_attestations: {
        Row: {
          attestation_date: string
          created_at: string
          merkle_root: string
          signature: string | null
          signed_at: string | null
          signer_kid: string | null
          total_balance: number
          total_wagered: number
          total_won: number
          user_count: number
        }
        Insert: {
          attestation_date: string
          created_at?: string
          merkle_root: string
          signature?: string | null
          signed_at?: string | null
          signer_kid?: string | null
          total_balance: number
          total_wagered: number
          total_won: number
          user_count: number
        }
        Update: {
          attestation_date?: string
          created_at?: string
          merkle_root?: string
          signature?: string | null
          signed_at?: string | null
          signer_kid?: string | null
          total_balance?: number
          total_wagered?: number
          total_won?: number
          user_count?: number
        }
        Relationships: []
      }
      ledger_chain_heads: {
        Row: {
          last_hash: string
          last_seq: number
          updated_at: string
          user_id: string
        }
        Insert: {
          last_hash?: string
          last_seq?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          last_hash?: string
          last_seq?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      mines_games: {
        Row: {
          bet_amount: number
          client_seed: string
          completed_at: string | null
          created_at: string
          id: string
          idempotency_key: string
          mine_positions: number[]
          mines_count: number
          multiplier: number
          nonce: number
          payout: number | null
          revealed_tiles: number[]
          server_seed: string
          status: string
          user_id: string
        }
        Insert: {
          bet_amount: number
          client_seed: string
          completed_at?: string | null
          created_at?: string
          id?: string
          idempotency_key: string
          mine_positions: number[]
          mines_count: number
          multiplier?: number
          nonce: number
          payout?: number | null
          revealed_tiles?: number[]
          server_seed: string
          status?: string
          user_id: string
        }
        Update: {
          bet_amount?: number
          client_seed?: string
          completed_at?: string | null
          created_at?: string
          id?: string
          idempotency_key?: string
          mine_positions?: number[]
          mines_count?: number
          multiplier?: number
          nonce?: number
          payout?: number | null
          revealed_tiles?: number[]
          server_seed?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      notification_reads: {
        Row: {
          notification_id: string
          read_at: string
          user_id: string
        }
        Insert: {
          notification_id: string
          read_at?: string
          user_id: string
        }
        Update: {
          notification_id?: string
          read_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_reads_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string
          created_at: string
          created_by: string | null
          id: string
          level: string
          link: string | null
          title: string
          user_id: string | null
        }
        Insert: {
          body: string
          created_at?: string
          created_by?: string | null
          id?: string
          level?: string
          link?: string | null
          title: string
          user_id?: string | null
        }
        Update: {
          body?: string
          created_at?: string
          created_by?: string | null
          id?: string
          level?: string
          link?: string | null
          title?: string
          user_id?: string | null
        }
        Relationships: []
      }
      owner_withdrawals: {
        Row: {
          amount: number
          chain: string
          created_at: string
          id: string
          initiated_by: string
          note: string | null
          processed_at: string | null
          status: string
          to_address: string
          tx_hash: string | null
        }
        Insert: {
          amount: number
          chain: string
          created_at?: string
          id?: string
          initiated_by: string
          note?: string | null
          processed_at?: string | null
          status?: string
          to_address: string
          tx_hash?: string | null
        }
        Update: {
          amount?: number
          chain?: string
          created_at?: string
          id?: string
          initiated_by?: string
          note?: string | null
          processed_at?: string | null
          status?: string
          to_address?: string
          tx_hash?: string | null
        }
        Relationships: []
      }
      payment_gateway_keys: {
        Row: {
          key: string
          updated_at: string
          updated_by: string | null
          value: string
        }
        Insert: {
          key: string
          updated_at?: string
          updated_by?: string | null
          value: string
        }
        Update: {
          key?: string
          updated_at?: string
          updated_by?: string | null
          value?: string
        }
        Relationships: []
      }
      payout_holds: {
        Row: {
          amount: number
          attempts: number
          created_at: string
          hold_type: string
          id: string
          last_error: string | null
          reference_id: string | null
          release_after: string | null
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          user_id: string
        }
        Insert: {
          amount: number
          attempts?: number
          created_at?: string
          hold_type: string
          id?: string
          last_error?: string | null
          reference_id?: string | null
          release_after?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id: string
        }
        Update: {
          amount?: number
          attempts?: number
          created_at?: string
          hold_type?: string
          id?: string
          last_error?: string | null
          reference_id?: string | null
          release_after?: string | null
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      payout_requests: {
        Row: {
          amount_usd: number
          created_at: string
          destination: Json
          fee_usd: number
          flagged_reason: string | null
          id: string
          method: string
          net_usd: number
          processed_at: string | null
          review_note: string | null
          reviewed_by: string | null
          status: string
          tx_reference: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          amount_usd: number
          created_at?: string
          destination: Json
          fee_usd?: number
          flagged_reason?: string | null
          id?: string
          method: string
          net_usd: number
          processed_at?: string | null
          review_note?: string | null
          reviewed_by?: string | null
          status?: string
          tx_reference?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_usd?: number
          created_at?: string
          destination?: Json
          fee_usd?: number
          flagged_reason?: string | null
          id?: string
          method?: string
          net_usd?: number
          processed_at?: string | null
          review_note?: string | null
          reviewed_by?: string | null
          status?: string
          tx_reference?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      paypal_payment_intents: {
        Row: {
          amount_usd: number
          capture_id: string | null
          captured_amount: number | null
          created_at: string
          credited: boolean
          id: string
          last_error: string | null
          paypal_order_id: string | null
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          amount_usd: number
          capture_id?: string | null
          captured_amount?: number | null
          created_at?: string
          credited?: boolean
          id?: string
          last_error?: string | null
          paypal_order_id?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_usd?: number
          capture_id?: string | null
          captured_amount?: number | null
          created_at?: string
          credited?: boolean
          id?: string
          last_error?: string | null
          paypal_order_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      paypal_unmatched_payments: {
        Row: {
          amount_usd: number
          assigned_user_id: string | null
          created_at: string
          id: string
          payer_email: string | null
          paypal_capture_id: string
          paypal_order_id: string | null
          raw_event: Json
          resolved_at: string | null
          resolved_by: string | null
          status: string
          updated_at: string
        }
        Insert: {
          amount_usd: number
          assigned_user_id?: string | null
          created_at?: string
          id?: string
          payer_email?: string | null
          paypal_capture_id: string
          paypal_order_id?: string | null
          raw_event: Json
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount_usd?: number
          assigned_user_id?: string | null
          created_at?: string
          id?: string
          payer_email?: string | null
          paypal_capture_id?: string
          paypal_order_id?: string | null
          raw_event?: Json
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      phone_auth_secrets: {
        Row: {
          created_at: string
          secret: string
          user_id: string
        }
        Insert: {
          created_at?: string
          secret: string
          user_id: string
        }
        Update: {
          created_at?: string
          secret?: string
          user_id?: string
        }
        Relationships: []
      }
      phone_otp_codes: {
        Row: {
          attempts: number
          code: string
          created_at: string
          expires_at: string
          id: string
          phone: string
          verified: boolean
        }
        Insert: {
          attempts?: number
          code: string
          created_at?: string
          expires_at: string
          id?: string
          phone: string
          verified?: boolean
        }
        Update: {
          attempts?: number
          code?: string
          created_at?: string
          expires_at?: string
          id?: string
          phone?: string
          verified?: boolean
        }
        Relationships: []
      }
      platform_fees: {
        Row: {
          deposit_pct: number
          id: string
          sports_bet_pct: number
          trading_close_pct: number
          trading_open_pct: number
          updated_at: string
          updated_by: string | null
          withdrawal_flat: number
          withdrawal_pct: number
        }
        Insert: {
          deposit_pct?: number
          id?: string
          sports_bet_pct?: number
          trading_close_pct?: number
          trading_open_pct?: number
          updated_at?: string
          updated_by?: string | null
          withdrawal_flat?: number
          withdrawal_pct?: number
        }
        Update: {
          deposit_pct?: number
          id?: string
          sports_bet_pct?: number
          trading_close_pct?: number
          trading_open_pct?: number
          updated_at?: string
          updated_by?: string | null
          withdrawal_flat?: number
          withdrawal_pct?: number
        }
        Relationships: []
      }
      platform_revenue: {
        Row: {
          created_at: string
          date: string
          game_revenue: Json
          ggr: number
          id: string
          net_revenue: number
          total_payouts: number
          total_wagered: number
          updated_at: string
          withdrawal_fees: number
        }
        Insert: {
          created_at?: string
          date: string
          game_revenue?: Json
          ggr?: number
          id?: string
          net_revenue?: number
          total_payouts?: number
          total_wagered?: number
          updated_at?: string
          withdrawal_fees?: number
        }
        Update: {
          created_at?: string
          date?: string
          game_revenue?: Json
          ggr?: number
          id?: string
          net_revenue?: number
          total_payouts?: number
          total_wagered?: number
          updated_at?: string
          withdrawal_fees?: number
        }
        Relationships: []
      }
      platform_revenue_entries: {
        Row: {
          amount: number
          created_at: string
          currency: string
          fee_type: string
          id: string
          reference_id: string | null
          user_id: string | null
        }
        Insert: {
          amount: number
          created_at?: string
          currency?: string
          fee_type: string
          id?: string
          reference_id?: string | null
          user_id?: string | null
        }
        Update: {
          amount?: number
          created_at?: string
          currency?: string
          fee_type?: string
          id?: string
          reference_id?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      platform_wallet_keys: {
        Row: {
          chain: string
          created_at: string
          encrypted_private_key: string
          id: string
          wallet_address: string
        }
        Insert: {
          chain?: string
          created_at?: string
          encrypted_private_key: string
          id?: string
          wallet_address: string
        }
        Update: {
          chain?: string
          created_at?: string
          encrypted_private_key?: string
          id?: string
          wallet_address?: string
        }
        Relationships: []
      }
      platform_wallets: {
        Row: {
          balance: number
          chain: string
          created_at: string
          id: string
          label: string | null
          last_synced_at: string | null
          min_balance_alert: number
          native_balance: number
          onchain_balance: number
          onchain_native_balance: number
          onchain_sync_error: string | null
          onchain_synced_at: string | null
          sync_mode: string
          updated_at: string
          wallet_address: string | null
          wallet_type: string
        }
        Insert: {
          balance?: number
          chain: string
          created_at?: string
          id?: string
          label?: string | null
          last_synced_at?: string | null
          min_balance_alert?: number
          native_balance?: number
          onchain_balance?: number
          onchain_native_balance?: number
          onchain_sync_error?: string | null
          onchain_synced_at?: string | null
          sync_mode?: string
          updated_at?: string
          wallet_address?: string | null
          wallet_type: string
        }
        Update: {
          balance?: number
          chain?: string
          created_at?: string
          id?: string
          label?: string | null
          last_synced_at?: string | null
          min_balance_alert?: number
          native_balance?: number
          onchain_balance?: number
          onchain_native_balance?: number
          onchain_sync_error?: string | null
          onchain_synced_at?: string | null
          sync_mode?: string
          updated_at?: string
          wallet_address?: string | null
          wallet_type?: string
        }
        Relationships: []
      }
      portfolios: {
        Row: {
          amount: number
          average_buy_price: number | null
          created_at: string | null
          id: string
          token_name: string
          token_symbol: string
          updated_at: string | null
          user_id: string
        }
        Insert: {
          amount?: number
          average_buy_price?: number | null
          created_at?: string | null
          id?: string
          token_name: string
          token_symbol: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          average_buy_price?: number | null
          created_at?: string | null
          id?: string
          token_name?: string
          token_symbol?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          account_status: string
          avatar_url: string | null
          created_at: string | null
          daily_streak: number | null
          display_name: string | null
          email: string | null
          email_verified: boolean | null
          full_name: string | null
          id: string
          kyc_status: string
          last_login_at: string | null
          onboarding_completed: boolean
          onboarding_step: number
          phone: string | null
          phone_verified: boolean | null
          preferred_currency: string | null
          referral_code: string | null
          referred_by: string | null
          telegram_chat_id: string | null
          telegram_notifications_enabled: boolean
          two_factor_enabled: boolean | null
          updated_at: string | null
        }
        Insert: {
          account_status?: string
          avatar_url?: string | null
          created_at?: string | null
          daily_streak?: number | null
          display_name?: string | null
          email?: string | null
          email_verified?: boolean | null
          full_name?: string | null
          id: string
          kyc_status?: string
          last_login_at?: string | null
          onboarding_completed?: boolean
          onboarding_step?: number
          phone?: string | null
          phone_verified?: boolean | null
          preferred_currency?: string | null
          referral_code?: string | null
          referred_by?: string | null
          telegram_chat_id?: string | null
          telegram_notifications_enabled?: boolean
          two_factor_enabled?: boolean | null
          updated_at?: string | null
        }
        Update: {
          account_status?: string
          avatar_url?: string | null
          created_at?: string | null
          daily_streak?: number | null
          display_name?: string | null
          email?: string | null
          email_verified?: boolean | null
          full_name?: string | null
          id?: string
          kyc_status?: string
          last_login_at?: string | null
          onboarding_completed?: boolean
          onboarding_step?: number
          phone?: string | null
          phone_verified?: boolean | null
          preferred_currency?: string | null
          referral_code?: string | null
          referred_by?: string | null
          telegram_chat_id?: string | null
          telegram_notifications_enabled?: boolean
          two_factor_enabled?: boolean | null
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_referred_by_fkey"
            columns: ["referred_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          action_type: string
          attempt_count: number | null
          created_at: string | null
          id: string
          user_id: string
          window_start: string | null
        }
        Insert: {
          action_type: string
          attempt_count?: number | null
          created_at?: string | null
          id?: string
          user_id: string
          window_start?: string | null
        }
        Update: {
          action_type?: string
          attempt_count?: number | null
          created_at?: string | null
          id?: string
          user_id?: string
          window_start?: string | null
        }
        Relationships: []
      }
      razorpay_orders: {
        Row: {
          amount: number | null
          amount_inr: number
          amount_usdt: number
          created_at: string
          credited: boolean
          credited_at: string | null
          currency: string
          id: string
          inr_per_usdt: number
          method: string | null
          notes: Json | null
          razorpay_order_id: string
          razorpay_payment_id: string | null
          status: string
          updated_at: string
          user_id: string
        }
        Insert: {
          amount?: number | null
          amount_inr: number
          amount_usdt: number
          created_at?: string
          credited?: boolean
          credited_at?: string | null
          currency?: string
          id?: string
          inr_per_usdt?: number
          method?: string | null
          notes?: Json | null
          razorpay_order_id: string
          razorpay_payment_id?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount?: number | null
          amount_inr?: number
          amount_usdt?: number
          created_at?: string
          credited?: boolean
          credited_at?: string | null
          currency?: string
          id?: string
          inr_per_usdt?: number
          method?: string | null
          notes?: Json | null
          razorpay_order_id?: string
          razorpay_payment_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      reconcile_runs: {
        Row: {
          critical_count: number | null
          duration_ms: number | null
          error: string | null
          finished_at: string | null
          id: number
          info_count: number | null
          started_at: string
          summary: Json | null
          wallets_checked: number | null
          warning_count: number | null
        }
        Insert: {
          critical_count?: number | null
          duration_ms?: number | null
          error?: string | null
          finished_at?: string | null
          id?: number
          info_count?: number | null
          started_at?: string
          summary?: Json | null
          wallets_checked?: number | null
          warning_count?: number | null
        }
        Update: {
          critical_count?: number | null
          duration_ms?: number | null
          error?: string | null
          finished_at?: string | null
          id?: number
          info_count?: number | null
          started_at?: string
          summary?: Json | null
          wallets_checked?: number | null
          warning_count?: number | null
        }
        Relationships: []
      }
      referral_rewards: {
        Row: {
          created_at: string
          id: string
          paid_at: string | null
          qualified_at: string | null
          qualifying_deposit_amount: number | null
          referred_user_id: string
          referrer_user_id: string
          reward_amount: number
          source: string
          status: string
        }
        Insert: {
          created_at?: string
          id?: string
          paid_at?: string | null
          qualified_at?: string | null
          qualifying_deposit_amount?: number | null
          referred_user_id: string
          referrer_user_id: string
          reward_amount?: number
          source?: string
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          paid_at?: string | null
          qualified_at?: string | null
          qualifying_deposit_amount?: number | null
          referred_user_id?: string
          referrer_user_id?: string
          reward_amount?: number
          source?: string
          status?: string
        }
        Relationships: []
      }
      referrals: {
        Row: {
          created_at: string
          id: string
          qualified_at: string | null
          referee_bonus: number
          referee_id: string
          referrer_bonus: number
          referrer_id: string
          rewarded_at: string | null
          status: string
        }
        Insert: {
          created_at?: string
          id?: string
          qualified_at?: string | null
          referee_bonus?: number
          referee_id: string
          referrer_bonus?: number
          referrer_id: string
          rewarded_at?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          qualified_at?: string | null
          referee_bonus?: number
          referee_id?: string
          referrer_bonus?: number
          referrer_id?: string
          rewarded_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "referrals_referee_id_fkey"
            columns: ["referee_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referrals_referrer_id_fkey"
            columns: ["referrer_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      service_inquiries: {
        Row: {
          created_at: string
          email: string
          id: string
          message: string
          name: string
          phone: string | null
          service_id: string
          status: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          message: string
          name: string
          phone?: string | null
          service_id: string
          status?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          message?: string
          name?: string
          phone?: string | null
          service_id?: string
          status?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      sports_bets: {
        Row: {
          created_at: string
          fixture_id: string
          id: string
          odds_at_bet: number
          payout: number | null
          potential_payout: number
          selection: string
          settled_at: string | null
          stake: number
          status: string
          user_id: string
        }
        Insert: {
          created_at?: string
          fixture_id: string
          id?: string
          odds_at_bet: number
          payout?: number | null
          potential_payout: number
          selection: string
          settled_at?: string | null
          stake: number
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          fixture_id?: string
          id?: string
          odds_at_bet?: number
          payout?: number | null
          potential_payout?: number
          selection?: string
          settled_at?: string | null
          stake?: number
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sports_bets_fixture_id_fkey"
            columns: ["fixture_id"]
            isOneToOne: false
            referencedRelation: "sports_fixtures"
            referencedColumns: ["id"]
          },
        ]
      }
      sports_fixtures: {
        Row: {
          away_odds: number
          away_score: number | null
          away_team: string
          created_at: string
          draw_odds: number | null
          external_id: string
          home_odds: number
          home_score: number | null
          home_team: string
          id: string
          league: string
          sport: string
          start_time: string
          status: string
          updated_at: string
        }
        Insert: {
          away_odds?: number
          away_score?: number | null
          away_team: string
          created_at?: string
          draw_odds?: number | null
          external_id: string
          home_odds?: number
          home_score?: number | null
          home_team: string
          id?: string
          league: string
          sport: string
          start_time: string
          status?: string
          updated_at?: string
        }
        Update: {
          away_odds?: number
          away_score?: number | null
          away_team?: string
          created_at?: string
          draw_odds?: number | null
          external_id?: string
          home_odds?: number
          home_score?: number | null
          home_team?: string
          id?: string
          league?: string
          sport?: string
          start_time?: string
          status?: string
          updated_at?: string
        }
        Relationships: []
      }
      stakes: {
        Row: {
          amount: number
          auto_compound: boolean | null
          created_at: string | null
          end_date: string | null
          id: string
          reward_rate: number
          start_date: string | null
          status: string
          total_rewards: number | null
          user_id: string
        }
        Insert: {
          amount: number
          auto_compound?: boolean | null
          created_at?: string | null
          end_date?: string | null
          id?: string
          reward_rate: number
          start_date?: string | null
          status?: string
          total_rewards?: number | null
          user_id: string
        }
        Update: {
          amount?: number
          auto_compound?: boolean | null
          created_at?: string | null
          end_date?: string | null
          id?: string
          reward_rate?: number
          start_date?: string | null
          status?: string
          total_rewards?: number | null
          user_id?: string
        }
        Relationships: []
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
        }
        Relationships: []
      }
      sweep_attempts: {
        Row: {
          action: string
          address: string
          chain: string
          created_at: string
          error: string | null
          id: string
          run_id: string
          tx_hash: string | null
          usdt_balance: number
          user_id: string
        }
        Insert: {
          action: string
          address: string
          chain: string
          created_at?: string
          error?: string | null
          id?: string
          run_id: string
          tx_hash?: string | null
          usdt_balance?: number
          user_id: string
        }
        Update: {
          action?: string
          address?: string
          chain?: string
          created_at?: string
          error?: string | null
          id?: string
          run_id?: string
          tx_hash?: string | null
          usdt_balance?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "sweep_attempts_run_id_fkey"
            columns: ["run_id"]
            isOneToOne: false
            referencedRelation: "sweep_runs"
            referencedColumns: ["id"]
          },
        ]
      }
      sweep_runs: {
        Row: {
          admin_id: string
          chains: string[]
          created_at: string
          error: string | null
          id: string
          min_usdt: number
          mode: string
          status: string
          summary: Json
          total_addresses: number
          total_usdt_found: number
          total_usdt_swept: number
          total_with_balance: number
        }
        Insert: {
          admin_id: string
          chains: string[]
          created_at?: string
          error?: string | null
          id?: string
          min_usdt?: number
          mode: string
          status?: string
          summary?: Json
          total_addresses?: number
          total_usdt_found?: number
          total_usdt_swept?: number
          total_with_balance?: number
        }
        Update: {
          admin_id?: string
          chains?: string[]
          created_at?: string
          error?: string | null
          id?: string
          min_usdt?: number
          mode?: string
          status?: string
          summary?: Json
          total_addresses?: number
          total_usdt_found?: number
          total_usdt_swept?: number
          total_with_balance?: number
        }
        Relationships: []
      }
      system_config: {
        Row: {
          key: string
          value: number
        }
        Insert: {
          key: string
          value: number
        }
        Update: {
          key?: string
          value?: number
        }
        Relationships: []
      }
      telegram_channel_broadcasts: {
        Row: {
          attempts: number
          channel_id: string
          created_at: string
          id: string
          kind: string
          last_error: string | null
          payload: Json
          rendered_text: string | null
          scheduled_at: string
          sent_at: string | null
          source_ref: string | null
          status: string
          telegram_message_id: number | null
        }
        Insert: {
          attempts?: number
          channel_id: string
          created_at?: string
          id?: string
          kind: string
          last_error?: string | null
          payload: Json
          rendered_text?: string | null
          scheduled_at?: string
          sent_at?: string | null
          source_ref?: string | null
          status?: string
          telegram_message_id?: number | null
        }
        Update: {
          attempts?: number
          channel_id?: string
          created_at?: string
          id?: string
          kind?: string
          last_error?: string | null
          payload?: Json
          rendered_text?: string | null
          scheduled_at?: string
          sent_at?: string | null
          source_ref?: string | null
          status?: string
          telegram_message_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "telegram_channel_broadcasts_channel_id_fkey"
            columns: ["channel_id"]
            isOneToOne: false
            referencedRelation: "telegram_channels"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_channels: {
        Row: {
          big_win_threshold_usd: number
          broadcast_big_wins: boolean
          broadcast_jackpots: boolean
          broadcast_leaderboard: boolean
          broadcast_promos: boolean
          channel_chat_id: string | null
          channel_username: string
          created_at: string
          display_name: string | null
          enabled: boolean
          id: string
          last_big_win_id: string | null
          last_jackpot_id: string | null
          last_leaderboard_at: string | null
          last_promo_id: string | null
          updated_at: string
        }
        Insert: {
          big_win_threshold_usd?: number
          broadcast_big_wins?: boolean
          broadcast_jackpots?: boolean
          broadcast_leaderboard?: boolean
          broadcast_promos?: boolean
          channel_chat_id?: string | null
          channel_username: string
          created_at?: string
          display_name?: string | null
          enabled?: boolean
          id?: string
          last_big_win_id?: string | null
          last_jackpot_id?: string | null
          last_leaderboard_at?: string | null
          last_promo_id?: string | null
          updated_at?: string
        }
        Update: {
          big_win_threshold_usd?: number
          broadcast_big_wins?: boolean
          broadcast_jackpots?: boolean
          broadcast_leaderboard?: boolean
          broadcast_promos?: boolean
          channel_chat_id?: string | null
          channel_username?: string
          created_at?: string
          display_name?: string | null
          enabled?: boolean
          id?: string
          last_big_win_id?: string | null
          last_jackpot_id?: string | null
          last_leaderboard_at?: string | null
          last_promo_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      telegram_dead_letter: {
        Row: {
          attempts: number
          chat_id: string | null
          created_at: string
          id: number
          last_error: string | null
          last_status: number | null
          method: string
          payload: Json
          replayed_at: string | null
          source: string | null
        }
        Insert: {
          attempts?: number
          chat_id?: string | null
          created_at?: string
          id?: number
          last_error?: string | null
          last_status?: number | null
          method: string
          payload: Json
          replayed_at?: string | null
          source?: string | null
        }
        Update: {
          attempts?: number
          chat_id?: string | null
          created_at?: string
          id?: number
          last_error?: string | null
          last_status?: number | null
          method?: string
          payload?: Json
          replayed_at?: string | null
          source?: string | null
        }
        Relationships: []
      }
      telegram_delivery_log: {
        Row: {
          attempt: number
          chat_id: string | null
          created_at: string
          error: string | null
          id: number
          latency_ms: number | null
          method: string
          ok: boolean
          source: string | null
          status: number | null
          transport: string
        }
        Insert: {
          attempt?: number
          chat_id?: string | null
          created_at?: string
          error?: string | null
          id?: number
          latency_ms?: number | null
          method: string
          ok: boolean
          source?: string | null
          status?: number | null
          transport: string
        }
        Update: {
          attempt?: number
          chat_id?: string | null
          created_at?: string
          error?: string | null
          id?: number
          latency_ms?: number | null
          method?: string
          ok?: boolean
          source?: string | null
          status?: number | null
          transport?: string
        }
        Relationships: []
      }
      telegram_link_tokens: {
        Row: {
          created_at: string
          expires_at: string
          token: string
          used_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          expires_at?: string
          token: string
          used_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          token?: string
          used_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      trading_positions: {
        Row: {
          closed_at: string | null
          closed_price: number | null
          created_at: string
          entry_price: number
          id: string
          leverage: number
          liquidation_price: number
          margin: number
          position_type: string
          realized_pnl: number | null
          size: number
          status: string
          stop_loss: number | null
          symbol: string
          take_profit: number | null
          updated_at: string
          user_id: string
        }
        Insert: {
          closed_at?: string | null
          closed_price?: number | null
          created_at?: string
          entry_price: number
          id?: string
          leverage?: number
          liquidation_price: number
          margin: number
          position_type: string
          realized_pnl?: number | null
          size: number
          status?: string
          stop_loss?: number | null
          symbol: string
          take_profit?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          closed_at?: string | null
          closed_price?: number | null
          created_at?: string
          entry_price?: number
          id?: string
          leverage?: number
          liquidation_price?: number
          margin?: number
          position_type?: string
          realized_pnl?: number | null
          size?: number
          status?: string
          stop_loss?: number | null
          symbol?: string
          take_profit?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      transactions: {
        Row: {
          amount: number
          created_at: string | null
          fee: number | null
          from_token: string | null
          id: string
          price: number | null
          status: string
          to_token: string | null
          type: string
          user_id: string
        }
        Insert: {
          amount: number
          created_at?: string | null
          fee?: number | null
          from_token?: string | null
          id?: string
          price?: number | null
          status?: string
          to_token?: string | null
          type: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string | null
          fee?: number | null
          from_token?: string | null
          id?: string
          price?: number | null
          status?: string
          to_token?: string | null
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      two_factor_credentials: {
        Row: {
          created_at: string | null
          enabled: boolean | null
          method: string | null
          pin_hash: string | null
          updated_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string | null
          enabled?: boolean | null
          method?: string | null
          pin_hash?: string | null
          updated_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string | null
          enabled?: boolean | null
          method?: string | null
          pin_hash?: string | null
          updated_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      upi_deposits: {
        Row: {
          amount_inr: number
          amount_usdt: number | null
          created_at: string
          credited_at: string | null
          id: string
          review_note: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          updated_at: string
          user_id: string
          user_upi_id: string
          utr_reference: string
        }
        Insert: {
          amount_inr: number
          amount_usdt?: number | null
          created_at?: string
          credited_at?: string | null
          id?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
          user_id: string
          user_upi_id: string
          utr_reference: string
        }
        Update: {
          amount_inr?: number
          amount_usdt?: number | null
          created_at?: string
          credited_at?: string | null
          id?: string
          review_note?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          updated_at?: string
          user_id?: string
          user_upi_id?: string
          utr_reference?: string
        }
        Relationships: []
      }
      user_deposit_addresses: {
        Row: {
          address: string
          chain: string
          created_at: string
          derivation_index: number | null
          id: string
          user_id: string
        }
        Insert: {
          address: string
          chain: string
          created_at?: string
          derivation_index?: number | null
          id?: string
          user_id: string
        }
        Update: {
          address?: string
          chain?: string
          created_at?: string
          derivation_index?: number | null
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      user_rate_limits: {
        Row: {
          active_games: number
          bets_hour_window_start: string
          bets_last_hour: number
          deposits_day_start: string
          deposits_today: number
          updated_at: string
          user_id: string
          withdrawals_day_start: string
          withdrawals_today: number
        }
        Insert: {
          active_games?: number
          bets_hour_window_start?: string
          bets_last_hour?: number
          deposits_day_start?: string
          deposits_today?: number
          updated_at?: string
          user_id: string
          withdrawals_day_start?: string
          withdrawals_today?: number
        }
        Update: {
          active_games?: number
          bets_hour_window_start?: string
          bets_last_hour?: number
          deposits_day_start?: string
          deposits_today?: number
          updated_at?: string
          user_id?: string
          withdrawals_day_start?: string
          withdrawals_today?: number
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          created_at: string | null
          created_by: string | null
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string | null
          created_by?: string | null
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      wallet_balance_snapshot_daily: {
        Row: {
          balance: number
          chain_head_hash: string
          chain_head_seq: number
          created_at: string
          drift: number
          ledger_sum: number
          locked_balance: number
          snapshot_date: string
          total_deposited: number
          total_wagered: number
          total_withdrawn: number
          total_won: number
          user_id: string
        }
        Insert: {
          balance: number
          chain_head_hash?: string
          chain_head_seq?: number
          created_at?: string
          drift?: number
          ledger_sum?: number
          locked_balance?: number
          snapshot_date: string
          total_deposited?: number
          total_wagered?: number
          total_withdrawn?: number
          total_won?: number
          user_id: string
        }
        Update: {
          balance?: number
          chain_head_hash?: string
          chain_head_seq?: number
          created_at?: string
          drift?: number
          ledger_sum?: number
          locked_balance?: number
          snapshot_date?: string
          total_deposited?: number
          total_wagered?: number
          total_withdrawn?: number
          total_won?: number
          user_id?: string
        }
        Relationships: []
      }
      wallet_balance_snapshot_pre_v2: {
        Row: {
          balance: number
          ledger_sum: number
          locked_balance: number
          snapshotted_at: string
          total_deposited: number
          total_wagered: number
          total_withdrawn: number
          total_won: number
          user_id: string
        }
        Insert: {
          balance: number
          ledger_sum?: number
          locked_balance?: number
          snapshotted_at?: string
          total_deposited?: number
          total_wagered?: number
          total_withdrawn?: number
          total_won?: number
          user_id: string
        }
        Update: {
          balance?: number
          ledger_sum?: number
          locked_balance?: number
          snapshotted_at?: string
          total_deposited?: number
          total_wagered?: number
          total_withdrawn?: number
          total_won?: number
          user_id?: string
        }
        Relationships: []
      }
      wallet_transactions: {
        Row: {
          amount: number
          created_at: string
          description: string | null
          id: string
          status: string
          type: string
          user_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          description?: string | null
          id?: string
          status?: string
          type: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          description?: string | null
          id?: string
          status?: string
          type?: string
          user_id?: string
        }
        Relationships: []
      }
      wallet_withdrawals: {
        Row: {
          amount: number
          created_at: string
          id: string
          processed_at: string | null
          reviewed_by: string | null
          status: string
          user_id: string
        }
        Insert: {
          amount: number
          created_at?: string
          id?: string
          processed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id: string
        }
        Update: {
          amount?: number
          created_at?: string
          id?: string
          processed_at?: string | null
          reviewed_by?: string | null
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      wallets: {
        Row: {
          balance: number
          created_at: string
          id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          balance?: number
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          balance?: number
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      wheel_spins: {
        Row: {
          created_at: string
          id: string
          prize_amount: number
          prize_type: string
          spin_date: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          prize_amount?: number
          prize_type: string
          spin_date?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          prize_amount?: number
          prize_type?: string
          spin_date?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      c7_cards_games_safe: {
        Row: {
          bet_amount: number | null
          client_seed: string | null
          created_at: string | null
          id: string | null
          nonce: number | null
          payout: number | null
          server_seed: string | null
          server_seed_hashed: string | null
          settled_at: string | null
          state: Json | null
          status: string | null
          user_id: string | null
          winner_seat: number | null
        }
        Insert: {
          bet_amount?: number | null
          client_seed?: string | null
          created_at?: string | null
          id?: string | null
          nonce?: number | null
          payout?: number | null
          server_seed?: never
          server_seed_hashed?: string | null
          settled_at?: string | null
          state?: Json | null
          status?: string | null
          user_id?: string | null
          winner_seat?: number | null
        }
        Update: {
          bet_amount?: number | null
          client_seed?: string | null
          created_at?: string | null
          id?: string | null
          nonce?: number | null
          payout?: number | null
          server_seed?: never
          server_seed_hashed?: string | null
          settled_at?: string | null
          state?: Json | null
          status?: string | null
          user_id?: string | null
          winner_seat?: number | null
        }
        Relationships: []
      }
      treasury_summary: {
        Row: {
          available_profit: number | null
          pending_withdrawals: number | null
          total_cold: number | null
          total_hot: number | null
          total_platform_funds: number | null
          total_user_balances: number | null
        }
        Relationships: []
      }
    }
    Functions: {
      _log_audit: {
        Args: {
          p_amount?: number
          p_details?: Json
          p_event: string
          p_user: string
        }
        Returns: undefined
      }
      admin_credit_upi_deposit: {
        Args: {
          p_action: string
          p_deposit_id: string
          p_note?: string
          p_usdt_amount?: number
        }
        Returns: Json
      }
      admin_force_complete_withdrawal: {
        Args: {
          p_mark_failed?: boolean
          p_reason?: string
          p_tx_hash?: string
          p_withdrawal_id: string
        }
        Returns: Json
      }
      admin_list_active_game_sessions: {
        Args: { p_limit?: number }
        Returns: {
          bet_amount: number
          client_seed: string
          created_at: string
          game_data: Json
          game_type: string
          id: string
          multiplier: number
          nonce: number
          payout: number
          profit: number
          server_seed_hash: string
          status: string
          user_id: string
        }[]
      }
      admin_list_audit_logs: {
        Args: { p_event_filter: string; p_limit: number }
        Returns: {
          amount: number | null
          created_at: string | null
          event_details: Json | null
          event_type: string
          id: string
          ip_address: string | null
          source: string | null
          status: string | null
          user_agent: string | null
          user_id: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "audit_logs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      admin_list_bonuses: {
        Args: never
        Returns: {
          amount: number
          claimed_count: number
          created_at: string
          expiry: string | null
          id: string
          is_active: boolean
          max_users: number
          name: string
          total_given: number
          wagering_req: number
        }[]
        SetofOptions: {
          from: "*"
          to: "bonus_campaigns"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      admin_list_cron_jobs: {
        Args: never
        Returns: {
          active: boolean
          jobname: string
          schedule: string
        }[]
      }
      admin_list_small_pending_withdrawals: {
        Args: { p_max_amount?: number }
        Returns: {
          amount: number
          chain: string
          id: string
        }[]
      }
      admin_pending_withdrawals_with_profile: {
        Args: { p_limit?: number }
        Returns: {
          amount: number
          chain: string
          created_at: string
          fee: number
          id: string
          masked_email: string
          net_amount: number
          processed_at: string
          review_note: string
          status: string
          to_address: string
          tx_code: string
          tx_hash: string
          user_id: string
        }[]
      }
      admin_reset_user_balance: {
        Args: { target_user_id: string }
        Returns: undefined
      }
      admin_resolve_payout: {
        Args: {
          p_action: string
          p_id: string
          p_reason?: string
          p_tx_reference?: string
        }
        Returns: Json
      }
      admin_revenue_summary: {
        Args: never
        Returns: {
          all_time: number
          fee_type: string
          month: number
          today: number
          week: number
        }[]
      }
      admin_set_wallet_live_balance: {
        Args: {
          p_balance: number
          p_chain: string
          p_native: number
          p_wallet_type: string
        }
        Returns: undefined
      }
      admin_treasury_recent_tx: {
        Args: { p_limit?: number }
        Returns: {
          address: string
          amount: number
          chain: string
          created_at: string
          direction: string
          id: string
          status: string
          tx_hash: string
          user_label: string
        }[]
      }
      admin_update_platform_fees: {
        Args: {
          p_deposit_pct: number
          p_sports_bet_pct: number
          p_trading_close_pct: number
          p_trading_open_pct: number
          p_withdrawal_flat: number
          p_withdrawal_pct: number
        }
        Returns: undefined
      }
      admin_upsert_bonus: {
        Args: {
          p_active: boolean
          p_amount: number
          p_expiry: string
          p_id: string
          p_max_users: number
          p_name: string
          p_wagering: number
        }
        Returns: string
      }
      admin_upsert_cold_wallet: {
        Args: { p_address: string; p_chain: string; p_label?: string }
        Returns: string
      }
      apply_ledger_entry: {
        Args: {
          p_amount: number
          p_description?: string
          p_game_type?: string
          p_idempotency_key: string
          p_reference_id: string
          p_type: string
          p_user_id: string
        }
        Returns: number
      }
      assert_admin_high_risk: { Args: never; Returns: undefined }
      atomic_portfolio_swap: {
        Args: {
          p_from_amount: number
          p_from_token: string
          p_to_amount: number
          p_to_token: string
        }
        Returns: undefined
      }
      attach_referrer: { Args: { p_code: string }; Returns: Json }
      broadcast_notification: {
        Args: {
          p_body: string
          p_level?: string
          p_link?: string
          p_target_user_id?: string
          p_title: string
        }
        Returns: string
      }
      cancel_payout_request: { Args: { p_id: string }; Returns: Json }
      casino_transfer_atomic: {
        Args: { p_amount: number; p_direction: string }
        Returns: number
      }
      ccavenue_claim_credit: {
        Args: { p_order_id: string; p_response?: Json; p_tracking_id?: string }
        Returns: Json
      }
      check_bet_rate_limit: { Args: { p_user_id: string }; Returns: boolean }
      check_hot_wallet_alerts: {
        Args: never
        Returns: {
          balance: number
          chain: string
          is_low: boolean
          min_balance_alert: number
        }[]
      }
      check_rate_limit: {
        Args: {
          _action_type: string
          _max_attempts: number
          _user_id: string
          _window_minutes: number
        }
        Returns: boolean
      }
      check_withdraw_rate_limit: {
        Args: { p_user_id: string }
        Returns: boolean
      }
      claim_daily_bonus: { Args: never; Returns: Json }
      claim_promotion: { Args: { p_campaign_id: string }; Returns: Json }
      cleanup_old_idempotency_keys: { Args: never; Returns: undefined }
      close_trading_position: {
        Args: { p_exit_price: number; p_position_id: string }
        Returns: number
      }
      consume_telegram_link_token: {
        Args: { p_chat_id: string; p_token: string }
        Returns: string
      }
      create_payout_request: {
        Args: {
          p_amount_usd: number
          p_destination: Json
          p_method: string
          p_user_id: string
        }
        Returns: Json
      }
      create_portfolio_withdrawal: {
        Args: { p_amount: number; p_token_symbol: string }
        Returns: string
      }
      create_stake_with_validation: {
        Args: { _amount: number; _auto_compound: boolean; _reward_rate: number }
        Returns: string
      }
      create_telegram_link_token: { Args: never; Returns: string }
      daily_wheel_spin: { Args: never; Returns: Json }
      decrement_platform_wallet: {
        Args: { p_amount: number; p_chain: string }
        Returns: number
      }
      delete_email: {
        Args: { message_id: number; queue_name: string }
        Returns: boolean
      }
      enqueue_email: {
        Args: { payload: Json; queue_name: string }
        Returns: number
      }
      ensure_user_setup: { Args: { p_user_id: string }; Returns: undefined }
      find_recent_paypal_intent: {
        Args: { p_amount: number; p_user_id: string }
        Returns: {
          id: string
          paypal_order_id: string
        }[]
      }
      gen_tx_code: { Args: never; Returns: string }
      get_active_game_session: { Args: { p_session_id: string }; Returns: Json }
      get_active_seed_info: { Args: { p_user_id: string }; Returns: Json }
      get_casino_stats: {
        Args: never
        Returns: {
          active_players: number
          biggest_win: number
          total_bets: number
          total_wagered: number
        }[]
      }
      get_crash_rounds_safe: {
        Args: { p_limit?: number }
        Returns: {
          crash_point: number
          crashed_at: string
          created_at: string
          id: string
          round_number: number
          server_seed: string
          server_seed_hash: string
          started_at: string
          status: string
        }[]
      }
      get_leaderboard: {
        Args: { p_limit?: number }
        Returns: {
          avatar_url: string
          display_name: string
          rank: number
          total_bets: number
          total_wagered: number
          total_won: number
          win_rate: number
        }[]
      }
      get_monthly_leaderboard: {
        Args: never
        Returns: {
          avatar_url: string
          bet_count: number
          display_name: string
          rank: number
          total_profit: number
          total_wagered: number
          user_id: string
        }[]
      }
      get_my_audit_log: {
        Args: { p_event_types?: string[]; p_limit?: number }
        Returns: {
          amount: number
          created_at: string
          event_details: Json
          event_type: string
          id: string
          ip_address: string
          user_agent: string
        }[]
      }
      get_my_leaderboard_rank: {
        Args: { _scope?: string }
        Returns: {
          bet_count: number
          rank: number
          total_profit: number
          total_wagered: number
        }[]
      }
      get_my_rg_settings: {
        Args: never
        Returns: {
          created_at: string
          daily_deposit_limit: number | null
          daily_loss_limit: number | null
          self_excluded_until: string | null
          session_time_limit: number | null
          updated_at: string
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "casino_settings"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      get_platform_deposit_addresses: {
        Args: never
        Returns: {
          address: string
          chain: string
        }[]
      }
      get_platform_hot_address: { Args: { p_chain: string }; Returns: string }
      get_public_casino_config: {
        Args: never
        Returns: {
          game_enabled_coinflip: boolean
          game_enabled_crash: boolean
          game_enabled_dice: boolean
          game_enabled_hilo: boolean
          game_enabled_keno: boolean
          game_enabled_limbo: boolean
          game_enabled_mines: boolean
          game_enabled_plinko: boolean
          game_enabled_wheel: boolean
          maintenance_mode: boolean
          max_bet: number
          min_bet: number
          platform_upi_id: string
        }[]
      }
      get_public_fees: {
        Args: never
        Returns: {
          deposit_pct: number
          id: string
          sports_bet_pct: number
          trading_close_pct: number
          trading_open_pct: number
          updated_at: string
          updated_by: string | null
          withdrawal_flat: number
          withdrawal_pct: number
        }
        SetofOptions: {
          from: "*"
          to: "platform_fees"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      get_recent_jackpot_wins: {
        Args: { p_limit?: number }
        Returns: {
          amount: number
          anonymous_id: string
          created_at: string
          game_type: string
          id: string
          tier: string
        }[]
      }
      get_referral_stats: { Args: never; Returns: Json }
      get_system_config: { Args: { p_key: string }; Returns: number }
      get_user_vip_stats: {
        Args: { _user_id: string }
        Returns: {
          member_since: string
          total_bets: number
          total_profit: number
          total_wagered: number
        }[]
      }
      get_user_withdrawal_summary: { Args: never; Returns: Json }
      get_weekly_leaderboard: {
        Args: never
        Returns: {
          avatar_url: string
          bet_count: number
          display_name: string
          rank: number
          total_profit: number
          total_wagered: number
          user_id: string
        }[]
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      increment_jackpots: { Args: { p_bet_amount: number }; Returns: undefined }
      list_promotions_with_status: {
        Args: never
        Returns: {
          amount: number
          claimed_count: number
          expiry: string
          id: string
          is_active: boolean
          max_users: number
          my_claim_id: string
          my_status: string
          my_wagered: number
          name: string
          wagering_req: number
        }[]
      }
      list_telegram_recipients: {
        Args: { p_target_user_id: string }
        Returns: {
          chat_id: string
          user_id: string
        }[]
      }
      log_admin_financial_action: {
        Args: {
          p_action: string
          p_after: Json
          p_before: Json
          p_reason: string
          p_target_ref: string
          p_target_user_id: string
        }
        Returns: string
      }
      log_audit_event: {
        Args: {
          _event_details?: Json
          _event_type: string
          _ip_address?: string
          _user_agent?: string
          _user_id: string
        }
        Returns: string
      }
      mark_notification_read: {
        Args: { p_notification_id: string }
        Returns: undefined
      }
      mark_paypal_intent_failed: {
        Args: { p_order_id: string; p_reason: string }
        Returns: undefined
      }
      move_to_dlq: {
        Args: {
          dlq_name: string
          message_id: number
          payload: Json
          source_queue: string
        }
        Returns: number
      }
      nextval_user_wallet_index: { Args: never; Returns: number }
      open_trading_position: {
        Args: {
          p_entry_price: number
          p_leverage: number
          p_margin: number
          p_position_type: string
          p_stop_loss?: number
          p_symbol: string
          p_take_profit?: number
        }
        Returns: string
      }
      place_sports_bet: {
        Args: { p_fixture_id: string; p_selection: string; p_stake: number }
        Returns: string
      }
      process_paypal_webhook_capture: {
        Args: {
          p_amount_usd: number
          p_capture_id: string
          p_order_id: string
          p_payer_email: string
          p_raw: Json
        }
        Returns: Json
      }
      qualify_referral: { Args: { p_referee_id: string }; Returns: Json }
      razorpay_claim_credit: {
        Args: { p_razorpay_order_id: string }
        Returns: {
          amount_inr: number
          amount_usdt: number
          id: string
          user_id: string
        }[]
      }
      read_email_batch: {
        Args: { batch_size: number; queue_name: string; vt: number }
        Returns: {
          message: Json
          msg_id: number
          read_ct: number
        }[]
      }
      record_paypal_capture: {
        Args: {
          p_amount_usd: number
          p_capture_id: string
          p_order_id: string
          p_user_id: string
        }
        Returns: Json
      }
      record_paypal_intent: {
        Args: { p_amount: number; p_order_id: string; p_user_id: string }
        Returns: string
      }
      refresh_rate_limits: { Args: { p_user_id: string }; Returns: undefined }
      request_game_launch_notify: {
        Args: { p_game_id: string }
        Returns: undefined
      }
      reserve_fair_seed_nonce: {
        Args: { p_user_id: string }
        Returns: {
          client_seed: string
          reserved_nonce: number
          seed_id: string
          server_seed: string
          server_seed_hash: string
        }[]
      }
      resolve_unmatched_paypal_payment: {
        Args: { p_target_user_id: string; p_unmatched_id: string }
        Returns: Json
      }
      rpc_admin_approve_withdrawal: {
        Args: { p_withdrawal_id: string }
        Returns: Json
      }
      rpc_admin_reject_withdrawal: {
        Args: { p_reason?: string; p_withdrawal_id: string }
        Returns: Json
      }
      rpc_apply_reconciliation: {
        Args: {
          p_amount: number
          p_description: string
          p_reference_id?: string
          p_user_id: string
        }
        Returns: Json
      }
      rpc_assert_breaker_closed: {
        Args: { p_scope: string }
        Returns: undefined
      }
      rpc_auto_reset_due_breakers: { Args: never; Returns: number }
      rpc_build_daily_attestation: {
        Args: { p_date?: string }
        Returns: {
          attestation_date: string
          created_at: string
          merkle_root: string
          signature: string | null
          signed_at: string | null
          signer_kid: string | null
          total_balance: number
          total_wagered: number
          total_won: number
          user_count: number
        }
        SetofOptions: {
          from: "*"
          to: "ledger_attestations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rpc_c7cards_settle: {
        Args: {
          p_final_state: Json
          p_game_id: string
          p_payout: number
          p_winner_seat: number
        }
        Returns: Json
      }
      rpc_c7cards_start: {
        Args: {
          p_bet_amount: number
          p_client_seed: string
          p_idempotency_key: string
          p_server_seed: string
          p_server_seed_hashed: string
          p_state: Json
        }
        Returns: Json
      }
      rpc_c7cards_update: {
        Args: { p_expected_nonce: number; p_game_id: string; p_new_state: Json }
        Returns: Json
      }
      rpc_compute_withdrawable: { Args: { p_user_id: string }; Returns: Json }
      rpc_crash_cashout_v2: {
        Args: {
          p_bet_id: string
          p_idempotency_key: string
          p_mult_at: number
          p_round_id: string
          p_user_id: string
        }
        Returns: Json
      }
      rpc_credit_fiat_deposit: {
        Args: {
          _amount_inr: number
          _order_id: string
          _payment_id: string
          _provider: string
          _signature: string
        }
        Returns: Json
      }
      rpc_finalize_attestation: {
        Args: { p_date: string; p_kid: string; p_signature: string }
        Returns: {
          attestation_date: string
          created_at: string
          merkle_root: string
          signature: string | null
          signed_at: string | null
          signer_kid: string | null
          total_balance: number
          total_wagered: number
          total_won: number
          user_count: number
        }
        SetofOptions: {
          from: "*"
          to: "ledger_attestations"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rpc_log_dual_path: {
        Args: {
          p_details?: Json
          p_duration_ms?: number
          p_engine: string
          p_error_code?: string
          p_request_id?: string
          p_route: string
          p_status: string
          p_user_id: string
        }
        Returns: undefined
      }
      rpc_mines_cashout: { Args: { p_game_id: string }; Returns: Json }
      rpc_mines_reveal_v2: {
        Args: { p_game_id: string; p_tile: number }
        Returns: Json
      }
      rpc_place_mines_bet: {
        Args: {
          p_bet_amount: number
          p_client_seed: string
          p_idempotency_key: string
          p_mines_count: number
        }
        Returns: Json
      }
      rpc_process_deposit: {
        Args: {
          p_amount: number
          p_description?: string
          p_payment_id: string
          p_provider: string
          p_user_id: string
        }
        Returns: Json
      }
      rpc_quarantine_sweep: { Args: never; Returns: number }
      rpc_quarantine_wallet: {
        Args: { p_reason: string; p_user_id: string }
        Returns: undefined
      }
      rpc_recompute_wallet_from_ledger: {
        Args: { p_user_id: string }
        Returns: Json
      }
      rpc_reconcile_user: {
        Args: { p_user_id: string }
        Returns: {
          drift: number
          ledger_sum: number
          projection_balance: number
          severity: string
          user_id: string
        }[]
      }
      rpc_reconcile_wallets: { Args: never; Returns: Json }
      rpc_release_due_holds: { Args: never; Returns: Json }
      rpc_release_quarantine: {
        Args: { p_reason: string; p_user_id: string }
        Returns: undefined
      }
      rpc_replay_attestation: { Args: { p_date: string }; Returns: Json }
      rpc_request_withdrawal_v2: {
        Args: {
          p_amount: number
          p_chain: string
          p_idempotency_key: string
          p_to_address: string
        }
        Returns: Json
      }
      rpc_reset_breaker: {
        Args: { p_reason: string; p_scope: string }
        Returns: undefined
      }
      rpc_safe_recompute_wallet: {
        Args: { p_force?: boolean; p_reason: string; p_user_id: string }
        Returns: Json
      }
      rpc_self_test: { Args: never; Returns: Json }
      rpc_snapshot_all_daily: { Args: { p_date?: string }; Returns: number }
      rpc_snapshot_user_daily: {
        Args: { p_date?: string; p_user_id: string }
        Returns: {
          balance: number
          chain_head_hash: string
          chain_head_seq: number
          created_at: string
          drift: number
          ledger_sum: number
          locked_balance: number
          snapshot_date: string
          total_deposited: number
          total_wagered: number
          total_withdrawn: number
          total_won: number
          user_id: string
        }
        SetofOptions: {
          from: "*"
          to: "wallet_balance_snapshot_daily"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rpc_snapshot_wallets_pre_v2: { Args: never; Returns: number }
      rpc_treasury_approve: { Args: { p_hold_id: string }; Returns: Json }
      rpc_treasury_reject: {
        Args: { p_hold_id: string; p_reason?: string }
        Returns: Json
      }
      rpc_trip_breaker: {
        Args: {
          p_auto_reset_minutes?: number
          p_metadata?: Json
          p_reason: string
          p_scope: string
        }
        Returns: undefined
      }
      rpc_user_stats: { Args: { _user_id: string }; Returns: Json }
      rpc_verify_ledger_chain: {
        Args: { p_from_seq?: number; p_user_id: string }
        Returns: {
          divergence_seq: number
          expected_hash: string
          head_hash: string
          head_seq: number
          stored_hash: string
          total_checked: number
        }[]
      }
      settle_sports_bets: {
        Args: {
          p_away_score: number
          p_fixture_id: string
          p_home_score: number
        }
        Returns: number
      }
      unlink_telegram: { Args: never; Returns: undefined }
      update_casino_balance: {
        Args: {
          p_amount: number
          p_description?: string
          p_reference_id?: string
          p_type: string
          p_user_id: string
        }
        Returns: number
      }
      update_client_seed: { Args: { p_new_seed: string }; Returns: undefined }
      update_wallet_balance: {
        Args: {
          p_amount: number
          p_description?: string
          p_type: string
          p_user_id: string
        }
        Returns: number
      }
      upsert_my_rg_settings: {
        Args: {
          p_daily_deposit: number
          p_daily_loss: number
          p_self_excluded_until: string
          p_session_minutes: number
        }
        Returns: undefined
      }
      upsert_sports_fixture: {
        Args: {
          p_away_odds: number
          p_away_team: string
          p_draw_odds: number
          p_external_id: string
          p_home_odds: number
          p_home_team: string
          p_league: string
          p_sport: string
          p_start_time: string
        }
        Returns: string
      }
      upsert_vault_secret: {
        Args: { p_name: string; p_value: string }
        Returns: undefined
      }
      validate_admin_pin_session: {
        Args: { p_token: string }
        Returns: boolean
      }
    }
    Enums: {
      app_role: "admin" | "moderator" | "user"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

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
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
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
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user"],
    },
  },
} as const
