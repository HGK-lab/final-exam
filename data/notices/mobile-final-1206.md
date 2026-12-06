# 모바일 프로그래밍 기초 기말 시험 범위 최종 공지 (12/06, 확정)

사용자가 붙여 준 교수님 공지 원문. 모바일 노트·문제의 범위 기준.

시험범위 : -확정완료

수업자료 4번 - 기능/실습 6번, 기능/실습 7번

수업자료 5번 - 기능/실습 9번, 기능/실습 10번

* 기능/실습 9 이벤트 처리 부분에서 관련 실습(추가 코드 구현) 부분 일부를 시험에 포함하겠습니다.
* 체스처는 제외입니다.
* 수업시간에 진행을 했으나 기본 코드 부분을 하단에 포함하였습니다. 실습 결과물이 없는 분은 하단 코드를 참고하세요.

시험 범위 제외 부분

- 수업자료 4번 기능/실습 7 파일 처리 부분에서 코드 부분은 제외
- 수업자료 5번 기능/실습 8 -apk 관련

시험문제 유형

- 모든 문제는 주관식, 서술형 문제로 출제 예정
- 클래스, 메소드, 레이아웃, 부분 코드 설명, 그리고 프로그램을 수행하는데 알고 있어야 된다고 판단되는 내용을 중심으로 출제 예정
- 전체 코드 설명 / 코드 작성 문제 제외

```java
// 이벤트 관련 실습 코드 중 일부입니다.
public class MainActivity extends AppCompatActivity implements View.OnClickListener,
                                                            View.OnLongClickListener,
                                                            View.OnFocusChangeListener,
                                                            View.OnKeyListener,
                                                            View.OnTouchListener{

    Button btn01;
    EditText edit01, edit02;
    TextView text01;

    OnBackPressedCallback callback;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        setContentView(R.layout.activity_main);
        ViewCompat.setOnApplyWindowInsetsListener(findViewById(R.id.main), (v, insets) -> {
            Insets systemBars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
            v.setPadding(systemBars.left, systemBars.top, systemBars.right, systemBars.bottom);
            return insets;
        });

        btn01 = (Button) findViewById(R.id.button01);
        btn01.setOnClickListener(this);
        btn01.setOnLongClickListener(this);

        edit01 = (EditText) findViewById(R.id.editText01);
        edit01.setOnFocusChangeListener(this);

        edit02 = (EditText) findViewById(R.id.editText02);
        edit02.setOnKeyListener(this);

        text01 = (TextView) findViewById(R.id.textView01);
        text01.setOnTouchListener(this);

        callback = new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                // 필요에 따라 구현
                Toast.makeText(MainActivity.this, "BackPressed", Toast.LENGTH_LONG).show();
                // finish();
            }
        };

        getOnBackPressedDispatcher().addCallback(this, callback);

    }

    @Override
    protected void onUserLeaveHint() {
        super.onUserLeaveHint();
        Toast.makeText(this,"홈키", Toast.LENGTH_LONG).show();
    }

//    @Override
//    public void onBackPressed() {
//        super.onBackPressed();
//    }

    @Override
    public void onClick(View v) {
        Toast.makeText(this, "onClick", Toast.LENGTH_LONG).show();
    }

    @Override
    public void onFocusChange(View v, boolean hasFocus) {
        String s = "";
        if(hasFocus) {
            ((EditText) v).setText("");
        } else {
            s = edit01.getText().toString();
            edit01.setText(s + " + focus change");
        }
    }

    @Override
    public boolean onKey(View v, int keyCode, KeyEvent event) {
        if(keyCode == KeyEvent.KEYCODE_VOLUME_UP) {
            text01.setText("Volume Up");
        }
        if(keyCode == KeyEvent.KEYCODE_VOLUME_DOWN) {
            text01.setText("Volume Down");
        }
        return false;
    }

    @Override
    public boolean onLongClick(View v) {
        Toast.makeText(this, "onLongClick", Toast.LENGTH_LONG).show();
        return true;
    }

    @Override
    public boolean onTouch(View v, MotionEvent event) {
        if(event.getAction() == MotionEvent.ACTION_DOWN) {
            text01.setText("ACTION_DOWN");
            return true;
        }
        if(event.getAction() == MotionEvent.ACTION_MOVE) {
//            text01.setText("ACTION_MOVE");
            int rawX = (int)event.getRawX();
            int rawY = (int)event.getRawY();
            int x = (int)event.getX();
            int y = (int)event.getY();

            text01.setText("getRawX/Y\n" + "x : " + rawX + "\ny : " + rawY + "\n\n" +
                    "getX/Y\n" + "x : " + x + "\ny : " + y);
            return true;
        }
        if(event.getAction() == MotionEvent.ACTION_UP) {
//            text01.setText("ACTION_UP");
            return true;
        }
        return false;
    }
}
```
